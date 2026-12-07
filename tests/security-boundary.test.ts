type LaborMatrix=Record<string,Record<string,Record<string,import('../app/hr/labor-engine.ts').LaborMonthResult>>>;
import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
const ids={owner:'00000000-0000-4000-8000-000000000001',editor:'00000000-0000-4000-8000-000000000002',viewer:'00000000-0000-4000-8000-000000000003',outsider:'00000000-0000-4000-8000-000000000004',unverified:'00000000-0000-4000-8000-000000000005'};
type User=keyof typeof ids;
async function fixture(){
 const db=new PGlite();
 await db.exec(`create role anon;create role authenticated;create schema auth;create schema storage;
 create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
 create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
 create function auth.jwt() returns jsonb language sql as $$select jsonb_build_object('email',current_setting('test.email',true))$$;
 grant usage on schema auth,storage to anon,authenticated;grant execute on all functions in schema auth to anon,authenticated;
 create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,metadata jsonb,unique(bucket_id,name));
 alter table storage.objects enable row level security;grant select,insert,update,delete on storage.objects to anon,authenticated;
 create policy unrelated_broad_storage_policy on storage.objects for all to anon,authenticated using(true) with check(true);`);
 const plan=JSON.parse(readFileSync(new URL('../supabase/schema-plan.json',import.meta.url),'utf8'));
 const incremental:string[]=plan.proposedIncrementalMigrations||[plan.proposedIncrementalMigration];
 for(const name of plan.baselineOrder.filter((n:string)=>!incremental.includes(n))){try{await db.exec(readFileSync(new URL(`../supabase/migrations/${name}`,import.meta.url),'utf8'));}catch(error){const e=error as {code?:string;message?:string};const type=e.message?.match(/type "([a-z_.]+)" does not exist/)?.[1]??'withheld';throw Object.assign(new Error(`Schema application failed: ${name}; missing type: ${type}`),{code:e.code});}}
 for(const user of Object.keys(ids) as User[])await db.query('insert into auth.users values($1,$2,$3)',[ids[user],`${user}@test.invalid`,user==='unverified'?null:'2026-01-01']);
 for(const user of ['owner','editor','viewer','unverified'] as User[])await db.query('insert into authorized_users(email,role) values($1,$2)',[`${user}@test.invalid`,user==='owner'?'admin':user==='unverified'?'editor':user]);
 await db.query('insert into app_state(id,payload,updated_by) values(1,$1,$2)',[JSON.stringify({employees:[],projects:[],syntheticMarker:'SYNTHETIC_ONLY'}),ids.owner]);
 const before=JSON.stringify((await db.query('select to_jsonb(s) as state,(select jsonb_agg(u order by email) from authorized_users u) as members from app_state s')).rows);
 for(const name of incremental)await db.exec(readFileSync(new URL(`../supabase/migrations/${name}`,import.meta.url),'utf8'));
 assert.equal(JSON.stringify((await db.query('select to_jsonb(s) as state,(select jsonb_agg(u order by email) from authorized_users u) as members from app_state s')).rows),before,'The proposed identity migration must preserve application rows and memberships');
 await db.query('insert into binder_environment_owner(user_id) values($1)',[ids.owner]);
 for(const user of ['editor','viewer'] as User[])await db.query('insert into finance_members(email,role,updated_by) values($1,$2,$3)',[`${user}@test.invalid`,user,ids.owner]);
 return db;
}
async function asUser(db:PGlite,user:User|null,email?:string){await db.exec('reset role');await db.query("select set_config('test.uid',$1,false),set_config('test.email',$2,false)",[user?ids[user]:'',email??(user?`${user}@test.invalid`:'')]);await db.exec(`set role ${user?'authenticated':'anon'}`);}

test('stale name changes return a terminal conflict and preserve the confirmed link and audit',async()=>{
 const db=await fixture();try{
  await db.query('update app_state set payload=$1 where id=1',[JSON.stringify({employees:[{id:'FIXTURE_EMPLOYEE',name:'Example'}],projects:[]})]);
  await asUser(db,'owner');
  const choice={documentName:'Example Full Name',employeeId:'FIXTURE_EMPLOYEE',expectedEmployeeId:null};
  await db.query('select binder_remember_insurance_names($1)',[JSON.stringify([choice])]);
  const before=JSON.stringify((await db.query('select to_jsonb(n) as link from hr_insurance_name_links n')).rows);
  await db.exec('reset role');const auditBefore=(await db.query<{n:number}>('select count(*)::int as n from hr_audit')).rows[0].n;
  await asUser(db,'owner');
  await assert.rejects(db.query('select binder_remember_insurance_names($1)',[JSON.stringify([{...choice,employeeId:'excluded'}])]),(error)=>(error as {code?:string}).code==='PT409');
  // Retrying the same confirmed value is deliberately idempotent, even with an old expectation.
  await db.query('select binder_remember_insurance_names($1)',[JSON.stringify([choice])]);
  assert.equal(JSON.stringify((await db.query('select to_jsonb(n) as link from hr_insurance_name_links n')).rows),before);
  await db.exec('reset role');assert.equal((await db.query<{n:number}>('select count(*)::int as n from hr_audit')).rows[0].n,auditBefore);
 }finally{await db.close();}
});

test('conflict migration is idempotent, preserves permissions and rolls back unknown function variants',async()=>{
 const db=await fixture();try{
  const migration=readFileSync(new URL('../supabase/migrations/20261103_rpc_conflict_status.sql',import.meta.url),'utf8');
  const metadata=async()=>JSON.stringify((await db.query("select oid,proname,md5(prosrc) as body,proowner,prosecdef,proacl::text,proconfig::text from pg_proc where pronamespace='public'::regnamespace order by oid")).rows);
  const before=await metadata();await db.exec(migration);assert.equal(await metadata(),before);
  for(const [signature,code] of [['public.binder_save_insurance(text,text,text,jsonb,integer)','40001'],['public.binder_finance_attachment_status(uuid,text,integer)','PT410']]){
   const definition=(await db.query<{definition:string}>('select pg_get_functiondef(to_regprocedure($1)) as definition',[signature])).rows[0].definition;
   await db.exec(definition.replace("errcode='PT409'",`errcode='${code}'`));
  }
  const unrecognized=await metadata();await assert.rejects(db.exec(migration));await db.exec('rollback');assert.equal(await metadata(),unrecognized);
 }finally{await db.close();}
});
test('all migrations preserve synthetic application rows and deny unregistered, unverified and spoofed identities',async()=>{
 const db=await fixture();try{
  const original=JSON.stringify((await db.query('select * from app_state')).rows);
  await asUser(db,null);await assert.rejects(db.query('select * from app_state'));await assert.rejects(db.query('select binder_finance_snapshot()'));await assert.rejects(db.query('select * from binder_environment_owner'));
  for(const user of ['outsider','unverified'] as User[]){await asUser(db,user);assert.equal((await db.query('select * from app_state')).rows.length,0);await assert.rejects(db.query('select binder_finance_snapshot()'));assert.equal((await db.query('select * from hr_insurance_documents')).rows.length,0);}
  await asUser(db,'outsider','owner@test.invalid');assert.equal((await db.query<{owner:boolean}>('select binder_is_access_owner() as owner')).rows[0].owner,false);assert.equal((await db.query('select * from app_state')).rows.length,0);
  await db.exec('reset role');assert.equal(JSON.stringify((await db.query('select * from app_state')).rows),original);
 }finally{await db.close();}
});
test('viewer cannot write or grant access; editor cannot promote itself; owner is resolved by verified subject',async()=>{
 const db=await fixture();try{
  await asUser(db,'viewer');assert.equal((await db.query('select * from app_state')).rows.length,1);
  assert.equal((await db.query("update app_state set payload='{}' where id=1 returning id")).rows.length,0);
  await assert.rejects(db.query("insert into app_state(id,payload) values(2,'{}')"));
  await assert.rejects(db.query("insert into authorized_users(email,role) values('outsider@test.invalid','admin')"));
  await assert.rejects(db.query("select binder_finance_save('{}'::jsonb,0)"));
  await asUser(db,'editor');assert.equal((await db.query("update authorized_users set role='admin' where email='editor@test.invalid' returning email")).rows.length,0);
  await assert.rejects(db.query("select binder_finance_member('outsider@test.invalid','editor',true,0)"));
  await asUser(db,'owner');assert.equal((await db.query<{owner:boolean}>('select binder_is_access_owner() as owner')).rows[0].owner,true);
  assert.equal((await db.query<{role:string}>('select binder_finance_role() as role')).rows[0].role,'owner');
  await assert.rejects(db.query("update authorized_users set active=false where email='owner@test.invalid'"));
  await assert.rejects(db.query("select binder_finance_member('owner@test.invalid','viewer',true,0)"));
  await assert.rejects(db.query('delete from binder_environment_owner'));
 }finally{await db.close();}
});
test('private Storage denies anonymous and guessed-path reads even with a broad unrelated permissive policy',async()=>{
 const db=await fixture();try{
  const buckets=await db.query<{id:string;public:boolean}>('select id,public from storage.buckets');assert.equal(buckets.rows.length,1);assert.equal(buckets.rows[0].public,false);const bucket=buckets.rows[0].id;
  const path='finance/00000000-0000-4000-8000-000000000010/00000000-0000-4000-8000-000000000011.pdf';
  await db.query("insert into finance_attachments(entity_type,entity_id,document_type,path,file_name,mime_type,size,checksum,status,version,created_by) values('contract','SYNTHETIC','SYNTHETIC',$1,'SYNTHETIC.pdf','application/pdf',5,$2,'active',1,$3)",[path,'a'.repeat(64),ids.owner]);
  await db.query('insert into storage.objects(bucket_id,name,metadata) values($1,$2,$3)',[bucket,path,JSON.stringify({size:5,mimetype:'application/pdf'})]);
  for(const user of [null,'outsider','unverified'] as (User|null)[]){await asUser(db,user);assert.equal((await db.query('select * from storage.objects where bucket_id=$1 and name=$2',[bucket,path])).rows.length,0);await assert.rejects(db.query('insert into storage.objects(bucket_id,name) values($1,$2)',[bucket,'finance/guessed.pdf']));}
  await asUser(db,'viewer');assert.equal((await db.query('select * from storage.objects where name=$1',[path])).rows.length,1);assert.equal((await db.query('delete from storage.objects where name=$1 returning name',[path])).rows.length,0);
 }finally{await db.close();}
});
test('database labor RPC applies explicit synthetic exemption data without identity-specific source rules',async()=>{
 const db=await fixture();try{
  const employee={id:'SYNTHETIC_EMPLOYEE',name:'SYNTHETIC_ARBITRARY_NAME',joined:'2025-01',left:null,salaries:{'2026-01':3000},insuranceExemptions:['health','pension','employment','accident']};
  const project={id:'SYNTHETIC_PROJECT',start:'2026-01',end:'2026-01',laborMethod:'actual-insurance',multiplier:false,includeRetirement:false,phases:[{id:'SYNTHETIC_PHASE',start:'2026-01',end:'2026-01'}],allocations:[{employeeId:employee.id,kind:'CASH',youthNew:true,rates:{}}]};
  const state=()=>JSON.stringify({employees:[employee],projects:[project]});
  await db.query('update app_state set payload=$1 where id=1',[state()]);
  const timestamp=(await db.query<{t:string}>('select updated_at::text as t from app_state where id=1')).rows[0].t;
  await asUser(db,'viewer');
  const cost=async()=>{const result=(await db.query<{s:LaborMatrix}>('select binder_hr_labor_amounts($1) as s',[timestamp])).rows[0].s;return result[project.id][employee.id]['2026-01'];};
  assert.deepEqual((await cost()).issues,[]);
  await db.exec('reset role');employee.insuranceExemptions=[];await db.query('update app_state set payload=$1 where id=1',[state()]);await asUser(db,'viewer');assert.ok((await cost()).issues.length>0);
 }finally{await db.close();}
});
