import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {makeDemoSchema,makeDemoSeed,demoPayloads} from '../scripts/demo-bootstrap.mjs';
import {assertValidFinanceData} from '../app/finance/model.ts';
import {makeFreshSchema} from '../build/fresh-schema.mjs';
async function skeleton(){const db=new PGlite();await db.exec(`create role anon;create role authenticated;create schema auth;create schema storage;
create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
create function auth.jwt() returns jsonb language sql as $$select jsonb_build_object('email',current_setting('test.email',true))$$;
grant usage on schema auth,storage to anon,authenticated;grant execute on all functions in schema auth to anon,authenticated;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,metadata jsonb,unique(bucket_id,name));
alter table storage.objects enable row level security;grant select,insert,update,delete on storage.objects to anon,authenticated;`);return db;}
test('fresh baseline and deterministic synthetic seed work without existing project data and refuse reapplication',async()=>{
 const db=await skeleton();try{
  assertValidFinanceData(demoPayloads().finance);const schema=await makeDemoSchema();await db.exec(schema);
  const roles=['owner','editor','viewer','outsider','unverified'];for(let i=0;i<roles.length;i++)await db.query('insert into auth.users values($1,$2,$3)',[`00000000-0000-4000-8000-${String(i+1).padStart(12,'0')}`,`binder-${roles[i]}@demo.invalid`,roles[i]==='unverified'?null:'2026-01-01']);
  await db.exec(makeDemoSeed());assert.equal((await db.query('select * from app_state')).rows.length,1);assert.equal((await db.query('select * from finance_state')).rows.length,1);assert.equal((await db.query('select * from authorized_users')).rows.length,4);assert.equal((await db.query('select * from finance_members')).rows.length,2);
  const snapshot=JSON.stringify((await db.query('select payload from app_state')).rows);await assert.rejects(db.exec(schema));await db.exec('rollback');assert.equal(JSON.stringify((await db.query('select payload from app_state')).rows),snapshot);
  await assert.rejects(db.exec(makeDemoSeed()));await db.exec('rollback');assert.equal(JSON.stringify((await db.query('select payload from app_state')).rows),snapshot);
 }finally{await db.close();}
});
test('synthetic seed refuses a database with unrecognized Auth fixtures before any insert',async()=>{
 const db=await skeleton();try{await db.exec(await makeDemoSchema());await db.query('insert into auth.users values($1,$2,now())',['00000000-0000-4000-8000-000000000001','SYNTHETIC_UNRECOGNIZED@example.invalid']);await assert.rejects(db.exec(makeDemoSeed()));await db.exec('rollback');assert.equal((await db.query('select * from app_state')).rows.length,0);assert.equal((await db.query('select * from binder_environment_owner')).rows.length,0);}finally{await db.close();}
});

test('company schema creates empty isolated tables and refuses unrelated pre-existing contents',async()=>{
 const schema=await makeFreshSchema(),db=await skeleton(),existing=await skeleton();
 try{
  await db.exec(schema);
  for(const table of ['app_state','finance_state','authorized_users','binder_environment_owner']){
   assert.equal((await db.query<{count:number}>(`select count(*) as count from public.${table}`)).rows[0].count,0);
  }
  await existing.exec('create table public.existing_workspace(id int);insert into public.existing_workspace values(1);');
  await assert.rejects(existing.exec(schema));await existing.exec('rollback');
  assert.equal((await existing.query<{count:number}>('select count(*) as count from public.existing_workspace')).rows[0].count,1);
  assert.equal((await existing.query<{table_name:string|null}>("select to_regclass('public.app_state') as table_name")).rows[0].table_name,null);
 }finally{await db.close();await existing.close();}
});
