type ProfileRow={employee_id:string;version:number;updated_at:string;profile:{hireDate?:string|null;lastWorkingDate?:string|null;customNote?:string;effective:Record<string,ReturnType<typeof setting>>}};
type ProfileAudit={target:string;actor_id:string;action:string;before_value:ProfileRow|null;after_value:ProfileRow};
import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { payrollSettingsForMonth } from '../app/hr/payroll.ts';

const operation=readFileSync(new URL('./fixtures/synthetic-payroll-adjustment.sql',import.meta.url),'utf8');
const actor='00000000-0000-0000-0000-000000000001';
const employees=[{id:'LEE',name:'SYNTHETIC_PERSON_1',joined:'2020-02'},{id:'KIM',name:'SYNTHETIC_PERSON_2',joined:'2023-04'},
 {id:'HEO',name:'SYNTHETIC_PERSON_3',joined:'2022-01'},{id:'OTHER',name:'다른직원',joined:'2024-01'}];
const setting=(mealExempt=200000,childcareExempt=0,dependents=1,eligibleChildren=0)=>({mealExempt,childcareExempt,dependents,eligibleChildren});
async function setup(){
 const db=new PGlite();
 await db.exec(`create schema auth;create table auth.users(id uuid primary key,email text);
  insert into auth.users values('${actor}','owner@example.invalid');
  create table public.authorized_users(email text primary key,active boolean,role text);
  insert into authorized_users values('owner@example.invalid',true,'admin');
  create table public.app_state(id integer primary key,payload jsonb,updated_at timestamptz default now());
  create table public.hr_employee_profiles(employee_id text primary key,version integer not null,profile jsonb not null,updated_at timestamptz default now(),updated_by uuid references auth.users(id));
  create table public.hr_audit(id bigint generated always as identity primary key,created_at timestamptz default now(),actor_id uuid,actor_email text,action text,target text,before_value jsonb,after_value jsonb);
  create table public.hr_insurance_documents(id integer primary key,entries jsonb);
  insert into hr_insurance_documents values(1,'[{"raw":"unchanged"}]');`);
 await db.query('insert into app_state(id,payload) values(1,$1)',[JSON.stringify({employees,projects:[{id:'unchanged'}]})]);
 return db;
}
async function save(db:PGlite,id:string,profile:unknown,version=4){await db.query('insert into hr_employee_profiles(employee_id,version,profile,updated_by) values($1,$2,$3,$4)',[id,version,JSON.stringify(profile),actor]);}
async function profiles(db:PGlite){return (await db.query<ProfileRow>('select * from hr_employee_profiles order by employee_id')).rows;}
const at=(row:ProfileRow|undefined,month:string)=>payrollSettingsForMonth({...row!.profile,employeeId:row!.employee_id,version:row!.version},month);
const comparableRow=(row:ProfileRow|null|undefined)=>({...row,updated_at:new Date(row!.updated_at).toISOString()});
async function untouched(db:PGlite){return JSON.stringify((await db.query('select (select jsonb_agg(t order by id) from app_state t) app,(select jsonb_agg(t order by id) from hr_insurance_documents t) notices')).rows);}

test('requested exemptions patch all existing boundaries, preserve unrelated fields/data, and keep an exact audit',async()=>{
 const db=await setup();try{
  const lee={hireDate:'2020-02-17',lastWorkingDate:null,customNote:'preserve',effective:{'2023-01':setting(100000,50000,2,1),'2024-05':setting(0,0,3,1),'2027-01':setting(150000,0,4,2)}};
  const kim={hireDate:'2023-04-05',lastWorkingDate:'2028-12-31',effective:{'2023-04':setting(100000,100000,3,1),'2026-05':setting(0,200000,2,0),'2026-09':setting(250000,0,4,2)}};
  const heo={effective:{'2021-03':setting(100000,100000,3,2),'2027-11':setting(200000,200000,2,1)}};
  const other={hireDate:'2024-01-01',effective:{'2024-01':setting(123456,654321,2,1)}};
  await save(db,'LEE',lee);await save(db,'KIM',kim);await save(db,'HEO',heo);await save(db,'OTHER',other);
  const before=await profiles(db),original=await untouched(db);
  await db.exec(operation);
  const rows=await profiles(db),get=(id:string)=>rows.find(r=>r.employee_id===id)!;
  assert.equal(await untouched(db),original);
  assert.deepEqual(get('OTHER'),before.find(r=>r.employee_id==='OTHER'));
  assert.equal(get('LEE').profile.customNote,'preserve');assert.equal(get('LEE').profile.hireDate,lee.hireDate);assert.equal(get('KIM').profile.lastWorkingDate,kim.lastWorkingDate);
  assert.deepEqual(at(get('LEE'),'2023-12'),setting(100000,50000,2,1));
  assert.deepEqual(at(get('LEE'),'2024-01'),setting(100000,200000,2,1));
  assert.deepEqual(at(get('LEE'),'2024-05'),setting(0,200000,3,1));
  assert.deepEqual(at(get('LEE'),'2028-12'),setting(150000,200000,4,2));
  assert.deepEqual(at(get('KIM'),'2023-04'),setting(100000,0,3,1));
  assert.deepEqual(at(get('KIM'),'2026-06'),setting(0,0,2,0));
  assert.deepEqual(at(get('KIM'),'2026-07'),setting(0,200000,2,0));
  assert.deepEqual(at(get('KIM'),'2028-01'),setting(250000,200000,4,2));
  assert.deepEqual(at(get('HEO'),'2021-03'),setting(0,0,3,2));
  assert.deepEqual(at(get('HEO'),'2029-01'),setting(0,0,2,1));
  const audit=(await db.query<ProfileAudit>('select * from hr_audit order by target')).rows;
  assert.deepEqual(audit.map(r=>r.target),['HEO','KIM','LEE']);
  for(const a of audit){assert.equal(a.actor_id,actor);assert.equal(a.action,'payroll.profile');assert.deepEqual(comparableRow(a.before_value),comparableRow(before.find(r=>r.employee_id===a.target)));assert.deepEqual(comparableRow(a.after_value),comparableRow(get(a.target)));assert.equal(get(a.target).version,5);}
  const once=JSON.stringify(rows);await db.exec(operation);assert.equal(JSON.stringify(await profiles(db)),once);assert.equal((await db.query('select * from hr_audit')).rows.length,3);
 }finally{await db.close();}
});

test('requested exemptions create editable profiles from defaults without inventing employment dates',async()=>{
 const db=await setup();try{await db.exec(operation);const rows=await profiles(db),get=(id:string)=>rows.find(r=>r.employee_id===id)!;
  assert.equal(rows.length,3);assert.deepEqual(at(get('LEE'),'2024-01'),setting(200000,200000));
  assert.deepEqual(at(get('KIM'),'2026-06'),setting());assert.deepEqual(at(get('KIM'),'2026-07'),setting(200000,200000));
  assert.deepEqual(at(get('HEO'),'2022-01'),setting(0,0));assert.deepEqual(at(get('HEO'),'2030-01'),setting(0,0));
  for(const row of rows){assert.equal(row.version,1);assert.equal(row.profile.hireDate,null);assert.equal(row.profile.lastWorkingDate,null);}
  assert.equal((await db.query<{before_value:ProfileRow|null}>('select before_value from hr_audit')).rows.every(r=>r.before_value===null),true);
  const heo=get('HEO')!;heo.profile.effective['2027-01']=setting(50000,10000);await db.query('update hr_employee_profiles set profile=$1 where employee_id=$2',[JSON.stringify(heo.profile),'HEO']);
  assert.deepEqual(at((await profiles(db)).find(r=>r.employee_id==='HEO'),'2027-01'),setting(50000,10000),'stored values remain editable, not hardcoded in runtime');
 }finally{await db.close();}
});

test('new cutovers do not retroactively copy later family settings',async()=>{
 const db=await setup();try{
  await save(db,'LEE',{hireDate:null,lastWorkingDate:null,effective:{'2026-10':setting(200000,200000,2,1)}},1);
  await save(db,'KIM',{hireDate:null,lastWorkingDate:null,effective:{'2026-10':setting(200000,200000,2,1)}},1);
  await db.exec(operation);const rows=await profiles(db),get=(id:string)=>rows.find(r=>r.employee_id===id)!;
  assert.deepEqual(at(get('LEE'),'2024-01'),setting(200000,200000,1,0));
  assert.deepEqual(at(get('LEE'),'2026-10'),setting(200000,200000,2,1));
  assert.deepEqual(at(get('KIM'),'2026-06'),setting(200000,0,1,0));
  assert.deepEqual(at(get('KIM'),'2026-07'),setting(200000,200000,1,0));
  assert.deepEqual(at(get('KIM'),'2026-10'),setting(200000,200000,2,1));
 }finally{await db.close();}
});

test('requested exemptions fail atomically for missing/duplicate staff or invalid existing settings',async()=>{
 for(const mode of ['missing','duplicate','duplicateId','invalid']){const db=await setup();try{
  if(mode==='missing')await db.query('update app_state set payload=$1',[JSON.stringify({employees:employees.filter(e=>e.id!=='HEO')})]);
  if(mode==='duplicate')await db.query('update app_state set payload=$1',[JSON.stringify({employees:[...employees,{id:'DUP',name:employees[0].name,joined:'2024-01'}]})]);
  if(mode==='duplicateId')await db.query('update app_state set payload=$1',[JSON.stringify({employees:[...employees,{id:'HEO',name:'다른사람',joined:'2024-01'}]})]);
  if(mode==='invalid')await save(db,'HEO',{effective:{'2026-13':setting()}});
  const before=JSON.stringify(await profiles(db)),original=await untouched(db);
  await assert.rejects(db.exec(operation),mode==='invalid'?/적용 월/:mode==='duplicateId'?/중복 직원 ID/:/동명이인/);await db.exec('rollback');
  assert.equal(JSON.stringify(await profiles(db)),before);assert.equal(await untouched(db),original);assert.equal((await db.query('select * from hr_audit')).rows.length,0);
 }finally{await db.close();}}
});

test('requested exemptions require the identified active administrator',async()=>{
 const db=await setup();try{await db.exec("update authorized_users set active=false");await assert.rejects(db.exec(operation),/관리자/);await db.exec('rollback');assert.equal((await profiles(db)).length,0);}finally{await db.close();}
});
