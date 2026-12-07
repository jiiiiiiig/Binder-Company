import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import test from 'node:test';
import { assertWorkspaceShape } from '../app/empty-workspace.ts';
import { assertValidFinanceData } from '../app/finance/model.ts';
import { makeCompanySeed } from '../build/company-bootstrap.mjs';
import { makeFreshSchema } from '../build/fresh-schema.mjs';
import { companyFixtureRoot } from './fixtures/company-root.ts';
const owner='owner@example.invalid',id='00000000-0000-4000-8000-000000000001';
async function fixture(){
 const db=new PGlite();
 await db.exec(`create role anon;create role authenticated;create schema auth;create schema storage;
 create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,raw_app_meta_data jsonb);
 create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
 create function auth.jwt() returns jsonb language sql as $$select jsonb_build_object('email',current_setting('test.email',true))$$;
 grant usage on schema auth,storage to anon,authenticated;grant execute on all functions in schema auth to anon,authenticated;
 create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,metadata jsonb,unique(bucket_id,name));
 alter table storage.objects enable row level security;grant select,insert,update,delete on storage.objects to anon,authenticated;`);
 await db.exec(await makeFreshSchema());return db;
}
test('initial company owner can access a valid empty workspace without copied demo records',async()=>{
 const db=await fixture();try{
  await db.query('insert into auth.users values($1,$2,now(),$3)',[id,owner,{provider:'google'}]);
  await db.exec(await makeCompanySeed('secondary',owner,companyFixtureRoot));
  const hr=(await db.query<{payload:ReturnType<typeof import('../app/empty-workspace.ts').emptyWorkspace>}>('select payload from public.app_state')).rows[0].payload;
  const finance=(await db.query<{payload:import('../app/finance/model.ts').FinanceData}>('select payload from public.finance_state')).rows[0].payload;
  assertWorkspaceShape(hr);assertValidFinanceData(finance);assert.deepEqual(hr.employees,[]);assert.deepEqual(hr.projects,[]);assert.deepEqual(finance.contracts,[]);
  await db.query("select set_config('test.uid',$1,false),set_config('test.email',$2,false)",[id,owner]);
  await db.exec('set role authenticated');assert.equal((await db.query<{allowed:boolean}>('select public.binder_is_access_owner() as allowed')).rows[0].allowed,true);
  assert.equal((await db.query('select id from public.app_state')).rows.length,1);
  await db.exec('reset role;set role anon');
  await assert.rejects(db.query('select id from public.app_state'));
 }finally{await db.close();}
});
test('company initialization rejects unverified, different and non-Google owner identities',async()=>{
 const db=await fixture();try{
  for(const [email,confirmed,provider] of [[owner,null,'google'],['other@example.invalid','2026-01-01','google'],[owner,'2026-01-01','email']]){
   await db.query('insert into auth.users values($1,$2,$3,$4)',[id,email,confirmed,{provider}]);
   await assert.rejects(db.exec(await makeCompanySeed('secondary',owner,companyFixtureRoot)));await db.exec('rollback');
   assert.equal((await db.query('select id from public.app_state')).rows.length,0);
   assert.equal((await db.query('select user_id from public.binder_environment_owner')).rows.length,0);
   await db.exec('delete from auth.users');
  }
 }finally{await db.close();}
});
test('initialization refuses an existing workspace and preserves all its saved fields',async()=>{
 const db=await fixture();try{
  await db.query('insert into auth.users values($1,$2,now(),$3)',[id,owner,{provider:'google'}]);
  await db.exec(await makeCompanySeed('secondary',owner,companyFixtureRoot));
  await db.exec(`update public.app_state set payload=jsonb_set(payload,'{preserved}', '"FIXTURE_ONLY"');`);
  const before=JSON.stringify((await db.query('select payload from public.app_state')).rows);
  await assert.rejects(db.exec(await makeCompanySeed('secondary',owner,companyFixtureRoot)));await db.exec('rollback');
  assert.equal(JSON.stringify((await db.query('select payload from public.app_state')).rows),before);
  assert.equal((await db.query('select user_id from public.binder_environment_owner')).rows.length,1);
 }finally{await db.close();}
});
test('primary targets and untrusted owner input cannot produce company initialization SQL',async()=>{
 for(const site of ['company','unknown',''])await assert.rejects(makeCompanySeed(site,owner));
 for(const email of ['',"x');select 1;--@example.invalid",'owner$$@example.invalid','owner@example.invalid\n'])await assert.rejects(makeCompanySeed('secondary',email));
});
