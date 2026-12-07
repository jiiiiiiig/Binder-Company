import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {PGlite} from '@electric-sql/pglite';
import {productionTransitionSql,PRODUCTION_TRANSITION_FILES} from '../build/production-transition.mjs';
const read=(name:string)=>readFileSync(new URL('../supabase/migrations/'+name,import.meta.url),'utf8');
const sources=Object.fromEntries(PRODUCTION_TRANSITION_FILES.map((name:string)=>[name,read(name)]));
async function fixture(ownerPresent=true){
 const db=new PGlite();await db.exec(`create role anon;create role authenticated;create schema auth;create schema storage;
 create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
 create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
 create function auth.jwt() returns jsonb language sql as $$select jsonb_build_object('email',current_setting('test.email',true))$$;
 grant usage on schema auth,storage to anon,authenticated;grant execute on all functions in schema auth to anon,authenticated;
 create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,metadata jsonb,unique(bucket_id,name));
 alter table storage.objects enable row level security;grant select,insert,update,delete on storage.objects to anon,authenticated;`);
 const plan=JSON.parse(readFileSync(new URL('../supabase/schema-plan.json',import.meta.url),'utf8'));
 for(const name of plan.baselineOrder.filter((n:string)=>!plan.proposedIncrementalMigrations.includes(n)))await db.exec(read(name));
 if(ownerPresent)await db.exec("insert into auth.users values('00000000-0000-4000-8000-000000000001','owner@example.invalid','2026-01-01');");
 await db.exec("create or replace function public.binder_is_access_owner() returns boolean language sql stable as $$select auth.uid() is not null and auth.jwt()->>'email'='owner@example.invalid'$$;");
 await db.exec(`create or replace function public.binder_hr_labor_amounts(p_expected_updated_at timestamptz) returns jsonb language plpgsql stable security definer set search_path='' as $$
 declare emp jsonb;t text;begin
 for emp in select value from jsonb_array_elements('[]'::jsonb) loop
 foreach t in array array['employment','accident'] loop
 if emp->>'id'='QA-LEGACY' and regexp_replace(emp->>'name','\\s','','g')='예시가' and t in ('employment','accident') then continue; end if;
 end loop;end loop;return '{}'::jsonb;end;$$;`);
 await db.query('insert into app_state(id,payload) values(1,$1)',[JSON.stringify({employees:[{id:'QA-LEGACY',name:'예시가',salaries:{'2026-01':0}}],projects:[]})]);
 const fp=(await db.query<{owner:string;calculator:string}>("select md5(pg_get_functiondef('public.binder_is_access_owner()'::regprocedure)) owner,md5(pg_get_functiondef('public.binder_hr_labor_amounts(timestamptz)'::regprocedure)) calculator")).rows[0];
 return {db,sql:productionTransitionSql(sources,fp),fp};
}
const business=async(db:PGlite)=>JSON.stringify((await db.query("select jsonb_build_object('state',(select jsonb_agg(t) from app_state t),'members',(select jsonb_agg(t) from authorized_users t),'profiles',(select jsonb_agg(t) from hr_employee_profiles t),'documents',(select jsonb_agg(t) from hr_insurance_documents t),'links',(select jsonb_agg(t) from hr_insurance_name_links t),'finance',(select jsonb_agg(t) from finance_state t),'files',(select jsonb_agg(t) from storage.objects t)) snapshot")).rows);
test('the atomic first transition retains business data and the exact existing owner and eligibility predicate',async()=>{
 const {db,sql}=await fixture();try{
  const before=await business(db);assert.doesNotMatch(sql,/QA-LEGACY|owner@example\.invalid|예시가/);
  await db.exec(sql);assert.equal(await business(db),before);
  assert.equal((await db.query<{v:number}>('select count(*)::int v from binder_environment_owner')).rows[0].v,1);
  assert.equal((await db.query<{v:number}>('select count(*)::int v from binder_schema_revisions')).rows[0].v,5);
  assert.equal((await db.query<{v:boolean}>("select binder_legacy_insurance_exempt_v1('QA-LEGACY','예시가','employment') v")).rows[0].v,true);
  await db.exec("select set_config('test.uid','00000000-0000-4000-8000-000000000001',false),set_config('test.email','owner@example.invalid',false);set role authenticated");
  assert.equal((await db.query<{v:boolean}>('select binder_is_access_owner() v')).rows[0].v,true);
  await assert.rejects(db.query('select * from binder_environment_owner'),error=>(error as {code:string}).code==='42501');
  await assert.rejects(db.query('select * from binder_schema_revisions'),error=>(error as {code:string}).code==='42501');
 }finally{await db.close();}
});
test('unknown ownership or a later migration failure rolls the entire first transition back with a fixed error',async()=>{
 for(const broken of ['owner','function']){
  const {db,sql,fp}=await fixture(broken!=='owner');try{
   if(broken==='function')await db.exec('drop function public.binder_finance_attachment_status(uuid,text,integer)');
   const before=await business(db);await assert.rejects(db.exec(sql),error=>{assert.equal((error as Error).message,'Binder first transition stopped; private details withheld');return true;});await db.exec('rollback');
   assert.equal(await business(db),before);assert.equal((await db.query<{v:unknown}>("select to_regclass('public.binder_environment_owner') v")).rows[0].v,null);
   assert.equal((await db.query<{v:unknown}>("select to_regprocedure('public.binder_legacy_insurance_exempt_v1(text,text,text)') v")).rows[0].v,null);
   assert.equal((await db.query<{v:string}>("select md5(pg_get_functiondef('public.binder_hr_labor_amounts(timestamptz)'::regprocedure)) v")).rows[0].v,fp.calculator);
  }finally{await db.close();}
 }
});
