import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { checkConnectionReadiness,validateReadinessProbe } from '../build/connection-readiness.mjs';
const migration=readFileSync(new URL('../supabase/migrations/20261109_connection_health.sql',import.meta.url),'utf8');
const digest=createHash('sha256').update(migration).digest('hex');
const registry={demo:{projectRef:'abcdefghijklmnopqrst'},production:{projectRef:'zyxwvutsrqponmlkjihg'}};
const input=(environment:'demo'|'production'='demo')=>({environment,projectRef:registry[environment].projectRef,publishableKey:'sb_publishable_EXAMPLE_PUBLIC_KEY_ONLY',migrationSha256:digest,review:{installed:true,definitionVerified:true,environment,projectRef:registry[environment].projectRef,signature:'public.binder_connection_health_v1()',migrationSha256:digest}});
test('constant readiness RPC is invoker-only and does not grant access to private application data',async()=>{
 const db=new PGlite();try{
  await db.exec("create role anon;create role authenticated;create table company_private(id int primary key,value text);insert into company_private values(1,'EXAMPLE_PRIVATE_VALUE');alter table company_private enable row level security;");
  await db.exec(migration);
  const attributes=(await db.query<{definer:boolean;config:string[];body:string}>("select prosecdef as definer,proconfig as config,prosrc as body from pg_proc where oid='public.binder_connection_health_v1()'::regprocedure")).rows[0];assert.equal(attributes.definer,false);assert.ok(attributes.config.includes('search_path=""'));assert.doesNotMatch(attributes.body,/company_private|auth\.|storage\./);
  for(const role of ['anon','authenticated']){await db.exec('set role '+role);const health=(await db.query<{result:unknown}>('select binder_connection_health_v1() as result')).rows[0].result;assert.deepEqual(health,{ready:true,schemaVersion:1});await assert.rejects(db.query('select * from company_private'));await db.exec('reset role');}
  assert.deepEqual((await db.query('select * from company_private')).rows,[{id:1,value:'EXAMPLE_PRIVATE_VALUE'}]);
  await assert.rejects(db.exec(migration));await db.exec('rollback');assert.equal((await db.query<{n:number}>('select count(*)::int as n from company_private')).rows[0].n,1);
 }finally{await db.close();}
});
test('readiness probe makes only one exact constant-RPC request with a publishable key and no session',async()=>{
 let calls=0;const result=await checkConnectionReadiness(input(),registry,async(url:RequestInfo|URL,options:RequestInit={})=>{
  calls++;assert.equal(url,'https://abcdefghijklmnopqrst.supabase.co/rest/v1/rpc/binder_connection_health_v1');assert.equal(options.method,'POST');assert.equal(options.body,'{}');assert.equal(options.credentials,'omit');assert.equal(options.redirect,'error');assert.equal(new Headers(options.headers).get('Authorization')??undefined,undefined);assert.ok(options.signal instanceof AbortSignal);return Response.json({ready:true,schemaVersion:1});
 });assert.equal(calls,1);assert.equal(result.ready,true);assert.equal(result.applicationRowsRequested,false);
});
test('a pre-existing overloaded RPC name stops the migration without replacing the function',async()=>{
 const db=new PGlite();try{
  await db.exec("create role anon;create role authenticated;create function binder_connection_health_v1(value integer default 0) returns text language sql as $$select 'EXAMPLE_EXISTING_VALUE'::text$$;");
  await assert.rejects(db.exec(migration));await db.exec('rollback');
  assert.equal((await db.query<{n:number}>("select count(*)::int as n from pg_proc where pronamespace='public'::regnamespace and proname='binder_connection_health_v1'")).rows[0].n,1);
  assert.equal((await db.query<{value:string}>('select binder_connection_health_v1(1) as value')).rows[0].value,'EXAMPLE_EXISTING_VALUE');
 }finally{await db.close();}
});
test('missing or crossed environment review and privileged keys cannot reach a transport',async()=>{
 const forbiddenFixtureKey=['sb','secret','EXAMPLE_FORBIDDEN_KEY'].join('_');
 const bad=[{...input(),review:undefined},{...input(),projectRef:registry.production.projectRef},{...input(),publishableKey:forbiddenFixtureKey},{...input(),review:{...input().review,definitionVerified:false}},{...input(),review:{...input().review,migrationSha256:'a'.repeat(64)}}];
 for(const item of bad)assert.throws(()=>validateReadinessProbe(item,registry));
 await assert.rejects(checkConnectionReadiness({...input(),review:undefined},registry,async()=>{assert.fail('No transport allowed');}));
});
test('failed or unexpected health responses never reveal original bodies or retry other endpoints',async()=>{
 for(const [response,expected] of [[Response.json({code:'PGRST003',message:'EXAMPLE_PRIVATE_BODY'},{status:504}),'PGRST003'],[Response.json({code:'PGRST202',message:'EXAMPLE_PRIVATE_BODY'},{status:404}),'PGRST202'],[Response.json({ready:true,schemaVersion:1,privateValue:'EXAMPLE_PRIVATE_BODY'}),'UNEXPECTED_RESPONSE'],[new Response('EXAMPLE_PRIVATE_BODY'.repeat(100)),'UNEXPECTED_RESPONSE']] as const){
  let calls=0;const result=await checkConnectionReadiness(input(),registry,async()=>{calls++;return response;});assert.equal(result.ready,false);assert.equal(result.code,expected);assert.equal(calls,1);assert.doesNotMatch(JSON.stringify(result),/EXAMPLE_PRIVATE_BODY/);
 }
 const timeout=await checkConnectionReadiness(input('production'),registry,async()=>{throw Object.assign(new Error('EXAMPLE_PRIVATE_BODY'),{name:'TimeoutError'});});assert.equal(timeout.code,'TIMEOUT');assert.equal(timeout.ready,false);assert.doesNotMatch(JSON.stringify(timeout),/EXAMPLE_PRIVATE_BODY/);
});
