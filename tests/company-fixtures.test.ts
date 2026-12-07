import {companyFixtureRoot} from './fixtures/company-root.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {makeFreshSchema} from '../build/fresh-schema.mjs';
import {companyFixturePlan,COMPANY_PROBE_ROLES} from '../build/company-fixtures.mjs';
import {verifyFreshCompanyBoundary} from '../scripts/demo-boundary-probe.mjs';
import {createHash} from 'node:crypto';
const fixture={origin:'binder-company-fixture-v1',freshOnly:true,runId:'20261123-0000-4000-8000-000000000001',attachmentId:'20261123-0000-4000-8000-000000000002',projectRef:'ssssssssssssssssssss',contractId:'BINDER_PROBE_20261123-0000-4000-8000-000000000001',path:'finance/20261123-0000-4000-8000-000000000001/20261123-0000-4000-8000-000000000002.png',checksum:'a'.repeat(64),size:68};
const owner='owner@example.invalid',ownerId='20261123-0000-4000-8000-000000000099';
async function database(){
 const db=new PGlite();await db.exec(`create role anon;create role authenticated;create schema auth;create schema storage;
 create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,raw_app_meta_data jsonb);
 create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
 create function auth.jwt() returns jsonb language sql as $$select jsonb_build_object('email',current_setting('test.email',true))$$;
 grant usage on schema auth,storage to anon,authenticated;grant execute on all functions in schema auth to anon,authenticated;
 create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,metadata jsonb,unique(bucket_id,name));
 alter table storage.objects enable row level security;grant select,insert,update,delete on storage.objects to anon,authenticated;`);
 await db.exec(await makeFreshSchema());
 const plan=await companyFixturePlan('secondary',fixture,owner,companyFixtureRoot);
 await db.query('insert into auth.users values($1,$2,now(),$3)',[ownerId,owner,{provider:'google'}]);
 for(const [index,role] of COMPANY_PROBE_ROLES.entries())await db.query('insert into auth.users values($1,$2,$3,$4)',[`20261123-0000-4000-8000-${String(index+10).padStart(12,'0')}`,plan.emails[role],role==='unverified'?null:'2026-01-01',{provider:'email',binder_company_probe:fixture.runId}]);
 return {db,plan};
}
test('disposable company seed and guarded cleanup preserve the designated Google identity',async()=>{
 const {db,plan}=await database();try{
  await db.exec(plan.seed);await db.exec(plan.verify);
  await db.query("select set_config('test.uid',$1,false),set_config('test.email',$2,false)",['20261123-0000-4000-8000-000000000010',plan.emails.owner]);
  await db.query('select public.binder_finance_download($1)',[fixture.attachmentId]);
  assert.equal((await db.query<{n:number}>('select count(*) as n from public.finance_audit')).rows[0].n,1);
  await db.exec(plan.cleanup);
  assert.equal((await db.query('select id from public.app_state')).rows.length,0);
  assert.equal((await db.query('select id from public.finance_state')).rows.length,0);
  assert.equal((await db.query('select email from auth.users where id=$1',[ownerId])).rows.length,1);
  assert.equal((await db.query('select id from auth.users')).rows.length,6);
  assert.equal((await db.query('select id from public.finance_audit')).rows.length,0);
 }finally{await db.close();}
});
test('fixture cleanup refuses audit records outside the exact generated download',async()=>{
 const {db,plan}=await database();try{
  await db.exec(plan.seed);
  await db.query("insert into public.finance_audit(actor_id,actor_email,action,target) values($1,$2,'unrelated.action','unrelated')",[ownerId,owner]);
  await assert.rejects(db.exec(plan.cleanup));await db.exec('rollback');
  assert.equal((await db.query('select id from public.finance_audit')).rows.length,1);
  assert.equal((await db.query('select id from public.app_state')).rows.length,1);
 }finally{await db.close();}
});
test('fixture setup refuses existing state; cleanup stops if any saved data was changed',async()=>{
 const {db,plan}=await database();try{
  await db.exec(plan.seed);await assert.rejects(db.exec(plan.seed));await db.exec('rollback');
  await db.exec("update public.finance_state set payload=jsonb_set(payload,'{preserved}', 'true'::jsonb)");
  await assert.rejects(db.exec(plan.cleanup));await db.exec('rollback');
  assert.equal((await db.query('select id from public.finance_state')).rows.length,1);
  assert.equal((await db.query('select id from public.app_state')).rows.length,1);
 }finally{await db.close();}
});
test('fixture plans and signed probes reject primary company, wrong backend and non-fixture identities before requests',async()=>{
 for(const site of ['company','unknown',''])await assert.rejects(companyFixturePlan(site,fixture,owner,companyFixtureRoot));
 await assert.rejects(companyFixturePlan('secondary',{...fixture,path:'finance/other/file.png'},owner,companyFixtureRoot));
 let requests=0;const transport=async()=>{requests++;throw Error();};
 const config={target:'production',siteId:'secondary',origin:'https://binder-secondary.example.invalid',supabaseUrl:'https://ssssssssssssssssssss.supabase.co',publishableKey:'sb_publishable_FIXTURE_ONLY'};
 const users=Object.fromEntries(COMPANY_PROBE_ROLES.map(role=>[role,{email:`binder-${role}.${fixture.runId}@company-probe.invalid`,password:'fixture-only-'.repeat(4)}]));
 await assert.rejects(verifyFreshCompanyBoundary({root:companyFixtureRoot,config:{...config,siteId:'company'},users,fixture,transport}));
 await assert.rejects(verifyFreshCompanyBoundary({root:companyFixtureRoot,config:{...config,supabaseUrl:'https://pppppppppppppppppppp.supabase.co'},users,fixture,transport}));
 await assert.rejects(verifyFreshCompanyBoundary({root:companyFixtureRoot,config,users:{...users,owner:{email:owner,password:'fixture-only-'.repeat(4)}},fixture,transport}));
 assert.equal(requests,0);
});

test('company backend verification uses signed fixture accounts and never invents deployed-version evidence',async()=>{
 const bytes=Buffer.from('fixture-image-only'),file={...fixture,checksum:createHash('sha256').update(bytes).digest('hex')};
 const users=Object.fromEntries(COMPANY_PROBE_ROLES.map(role=>[role,{email:`binder-${role}.${file.runId}@company-probe.invalid`,password:'fixture-only-'.repeat(4)}]));
 const config={target:'production',siteId:'secondary',origin:'https://binder-secondary.example.invalid',supabaseUrl:'https://ssssssssssssssssssss.supabase.co',publishableKey:'sb_publishable_FIXTURE_ONLY'};
 const transport=async(input:any,options:any={})=>{
  const url=new URL(input);assert.equal(url.origin,config.supabaseUrl);assert.equal(options.redirect,'error');
  const actor=options.headers.Authorization?.replace('Bearer fixture-','')||'anonymous',json=(data:any,status=200)=>Response.json(data,{status});
  if(url.pathname==='/auth/v1/token'){const role=JSON.parse(options.body).email.match(/^binder-(\w+)\./)[1];return role==='unverified'?json({},400):json({access_token:'fixture-'+role});}
  if(url.pathname.endsWith('/binder_finance_role'))return json(actor);
  if(url.pathname.endsWith('/binder_finance_snapshot'))return ['owner','editor','viewer'].includes(actor)?json({role:actor,data:{contracts:[{id:file.contractId}]}}):json({},403);
  if(url.pathname.endsWith('/binder_finance_download'))return json({path:file.path,checksum:file.checksum,mimeType:'image/png'});
  if(url.pathname.startsWith('/storage/v1/object/public/'))return json({},404);
  if(url.pathname.startsWith('/storage/v1/object/list/'))return json([]);
  if(url.pathname.startsWith('/storage/v1/object/'))return ['owner','viewer'].includes(actor)?new Response(bytes):json({},403);
  if(url.pathname==='/rest/v1/authorized_users')return options.method==='PATCH'?json([]):json([{email:users.viewer.email,role:'viewer'}]);
  if(['/rest/v1/app_state','/rest/v1/finance_state'].includes(url.pathname))return json(options.method==='PATCH'?[]:actor==='owner'?[{id:1}]:[]);
  throw Error('Unexpected fixture request');
 };
 const result=await verifyFreshCompanyBoundary({root:companyFixtureRoot,config,users,fixture:file,transport});assert.equal(result.verified,true);assert.equal(result.authorizationVerified,true);assert.equal(result.storageVerified,true);assert.equal(result.versionVerified,false);assert.equal(result.siteId,'secondary');
});
