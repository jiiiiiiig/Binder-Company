import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('confirmed PDF names persist privately; aliases and notices commit together without touching existing data',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create role anon;create role authenticated;create schema auth;
   create table auth.users(id uuid primary key);insert into auth.users values('00000000-0000-0000-0000-000000000001');
   create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
   create function auth.jwt() returns jsonb language sql as $$select jsonb_build_object('email','operator@example.invalid')$$;
   create function public.binder_has_role(roles text[]) returns boolean language sql as $$select current_setting('test.role',true)=any(roles)$$;
   grant usage on schema auth to authenticated;grant execute on all functions in schema auth to authenticated;
   create table public.app_state(id integer primary key,payload jsonb,updated_at timestamptz);
   select set_config('test.uid','00000000-0000-0000-0000-000000000001',false),set_config('test.role','admin',false);`);
  await db.query('insert into app_state values(1,$1,now())',[JSON.stringify({employees:[{id:'QA-A',name:'프랏',salaries:{'2026-09':3000}},{id:'QA-B',name:'다른직원'}],projects:[]})]);
  await db.exec(readFileSync(new URL('../supabase/migrations/20261027_hr_insurance.sql',import.meta.url),'utf8'));
  await db.exec(readFileSync(new URL('../supabase/migrations/20261027_hr_profiles.sql',import.meta.url),'utf8'));
  const entries=[{employeeId:'QA-A',employeeName:'IGNORED',sourceRow:'row-1',source:{type:'health',healthBilledTotal:200000,careBilledTotal:20000}}];
  await db.query('select binder_save_insurance($1,$2,$3,$4,$5)',['2026-08','health','a'.repeat(64),JSON.stringify(entries),0]);
  const snapshot=async()=>JSON.stringify((await db.query(`select (select jsonb_agg(s) from app_state s) app,
   (select jsonb_agg(d) from hr_insurance_documents d) documents,(select jsonb_agg(p) from hr_employee_profiles p) profiles`)).rows);
  const before=await snapshot();
  await db.exec(readFileSync(new URL('../supabase/migrations/20261029_hr_insurance_name_links.sql',import.meta.url),'utf8'));
  assert.equal(await snapshot(),before,'additive migration must not rewrite any existing salary, insurance or profile');
  assert.equal((await db.query('select * from hr_insurance_name_links')).rows.length,0,'no special-name seed or separate registration');
  const choice={documentName:'귈라트알데흐',employeeId:'QA-A',expectedEmployeeId:null};
  const save=(month:string,choices:unknown[],rows=entries,expected=0)=>db.query('select binder_save_insurance_with_names($1,$2,$3,$4,$5,$6)',[month,'health','b'.repeat(64),JSON.stringify(rows),expected,JSON.stringify(choices)]);
  await save('2026-09',[choice]);
  const names:unknown=(await db.query('select document_name,employee_id from hr_insurance_name_links')).rows;
  assert.deepEqual(names,[{document_name:'귈라트알데흐',employee_id:'QA-A'}]);
  const beforeExcludedMigration=JSON.stringify((await db.query(`select (select jsonb_agg(s) from app_state s) app,
   (select jsonb_agg(d) from hr_insurance_documents d) documents,(select jsonb_agg(p) from hr_employee_profiles p) profiles,
   (select jsonb_agg(n) from hr_insurance_name_links n) names,(select jsonb_agg(a) from hr_audit a) audit`)).rows);
  await db.exec(readFileSync(new URL('../supabase/migrations/20261029_hr_insurance_excluded_names.sql',import.meta.url),'utf8'));
  assert.equal(JSON.stringify((await db.query(`select (select jsonb_agg(s) from app_state s) app,
   (select jsonb_agg(d) from hr_insurance_documents d) documents,(select jsonb_agg(p) from hr_employee_profiles p) profiles,
   (select jsonb_agg(n) from hr_insurance_name_links n) names,(select jsonb_agg(a) from hr_audit a) audit`)).rows),beforeExcludedMigration,'excluded-name support must not rewrite existing money, profiles, names or audit');
  const auditCount=async()=>Number((await db.query<{n:number}>('select count(*)::integer n from hr_audit')).rows[0].n);
  const count=await auditCount();
  await db.query('select binder_remember_insurance_names($1)',[JSON.stringify([choice])]);
  assert.equal(await auditCount(),count,'same confirmed name is idempotent');
  await assert.rejects(save('2026-10',[{...choice,employeeId:'QA-B'}]),/먼저 변경/);
  assert.equal((await db.query("select * from hr_insurance_documents where month='2026-10'")).rows.length,0,'alias conflict rolls back notice and document audit');
  assert.equal(await auditCount(),count);
  await assert.rejects(save('2026-11',[{...choice,documentName:'unknown',employeeId:'not-a-current-employee'}]),/올바르지/);
  assert.equal((await db.query("select * from hr_insurance_documents where month='2026-11'")).rows.length,0);
  const changed=entries.map(e=>({...e,source:{...e.source,healthBilledTotal:200020}}));
  await assert.rejects(save('2026-09',[{documentName:'another name',employeeId:'QA-A',expectedEmployeeId:null}],changed,0),/다른 사용자/);
  assert.equal((await db.query("select * from hr_insurance_name_links where document_key='anothername'")).rows.length,0,'notice conflict must not remember new names');
  const exclusion={documentName:'외부 인력',employeeId:'excluded',expectedEmployeeId:null};
  await save('2026-12',[exclusion]);
  assert.equal((await db.query<{employee_id:string}>("select employee_id from hr_insurance_name_links where document_key='외부인력'")).rows[0].employee_id,'excluded','confirmed exclusion is stored without creating an employee');
  const exclusionAuditCount=await auditCount(),moneyBeforeRemember=await snapshot();
  await db.query('select binder_remember_insurance_names($1)',[JSON.stringify([exclusion])]);
  assert.equal(await auditCount(),exclusionAuditCount,'same excluded name is idempotent across subsequent PDFs');
  assert.equal(await snapshot(),moneyBeforeRemember,'relinking an original only remembers names; it does not resave insurance amounts');
  await assert.rejects(save('2027-01',[{documentName:'a new alias',employeeId:'QA-A',expectedEmployeeId:null},{...exclusion,employeeId:'QA-B'}]),/먼저 변경/);
  assert.equal((await db.query("select * from hr_insurance_documents where month='2027-01'")).rows.length,0);
  assert.equal((await db.query("select * from hr_insurance_name_links where document_key='anewalias'")).rows.length,0,'excluded-name conflict rolls back the document and other names atomically');
  await assert.rejects(save('2026-12',[{...exclusion,documentName:'another exclusion'}],changed,0),/다른 사용자/);
  assert.equal((await db.query("select * from hr_insurance_name_links where document_key='anotherexclusion'")).rows.length,0,'notice conflict must not remember exclusions');
  await assert.rejects(db.query('select binder_remember_insurance_names($1)',[JSON.stringify([{...exclusion,documentName:'invalid',employeeId:'excluded-typo'}])]),/올바르지/);
  await assert.rejects(db.query('select binder_remember_insurance_names($1)',[JSON.stringify([exclusion,{...exclusion,documentName:'외부인력'}])]),/올바르지/);
  await db.exec(`select set_config('test.role','viewer',false);set role authenticated;`);
  assert.equal((await db.query('select * from hr_insurance_name_links')).rows.length,0);
  await assert.rejects(db.query('select binder_remember_insurance_names($1)',[JSON.stringify([choice])]),/권한/);
  await assert.rejects(db.query('select binder_remember_insurance_names($1)',[JSON.stringify([exclusion])]),/권한/);
  await assert.rejects(save('2026-10',[choice]),/권한/);
  await db.exec(`reset role;select set_config('test.role','editor',false);set role authenticated;`);
  assert.equal((await db.query('select * from hr_insurance_name_links')).rows.length,2);
  await assert.rejects(db.exec("update hr_insurance_name_links set employee_id='QA-B'"),/permission denied/);
  await save('2026-10',[choice]);
  await db.query('select binder_remember_insurance_names($1)',[JSON.stringify([{...exclusion,documentName:'editor excluded'}])]);
  await db.query('select binder_remember_insurance_names($1)',[JSON.stringify([{...choice,documentName:'귈라트 알데흐',employeeId:'QA-B',expectedEmployeeId:'QA-A'}])]);
  assert.equal((await db.query<{employee_id:string}>("select employee_id from hr_insurance_name_links where document_key='귈라트알데흐'")).rows[0].employee_id,'QA-B','reviewed reassignment requires the latest expected target');
  await db.query('select binder_remember_insurance_names($1)',[JSON.stringify([{...exclusion,employeeId:'QA-A',expectedEmployeeId:'excluded'}])]);
  assert.equal((await db.query<{employee_id:string}>("select employee_id from hr_insurance_name_links where document_key='외부인력'")).rows[0].employee_id,'QA-A','a reviewed employee can replace an exclusion using the latest expected target');
  await db.exec(`reset role;set role anon;`);
  await assert.rejects(db.query('select * from hr_insurance_name_links'),/permission denied/);
  await assert.rejects(db.query('select binder_remember_insurance_names($1)',[JSON.stringify([choice])]),/permission denied/);
  await assert.rejects(db.query('select binder_remember_insurance_names($1)',[JSON.stringify([exclusion])]),/permission denied/);
 }finally{await db.close();}
});
