type LaborMatrix=Record<string,Record<string,Record<string,import('../app/hr/labor-engine.ts').LaborMonthResult>>>;
import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { resolveEmployeeInsurance,type InsuranceNotice } from '../app/hr/insurance.ts';
import { calculateLaborMonth } from '../app/hr/labor-engine.ts';
const employee={id:'qa-person',name:'검토직원',joined:'2026-09',left:null,salaries:{'2026-10':3000,'2026-11':3000},insuranceExemptions:[]};
const project={id:'qa-project',start:'2026-10',end:'2026-11',status:'참여중',multiplier:false,laborMethod:'actual-insurance' as const,phases:[{id:'qa-phase',start:'2026-10',end:'2026-11'}],allocations:[{employeeId:employee.id,kind:'현금' as const,rates:{'2026-10':20,'2026-11':20}}]};
const sources=[{type:'health' as const,healthBilledTotal:200000,careBilledTotal:20000},{type:'pension' as const,employee:135000,employer:135000},{type:'employment' as const,employeeUnemployment:9000,employerUnemployment:9000,employerSupport:3000},{type:'accident' as const,billedEmployerTotal:10000,wageClaimIncluded:1000}];
const notices:InsuranceNotice[]=sources.map((source,i)=>({id:'qa-'+i,version:1,month:'2026-10',type:source.type,uploadedAt:'2026-10-20T00:00:00Z',sourceHash:'a'.repeat(64),entries:i<2?[{employeeId:employee.id,employeeName:employee.name,source}]:[]}));

test('입사월이 지난 직원도 등록된 고용·산재 고지서에 없으면 해당 보험만0원이고 급여·건강·연금은 유지된다',()=>{
 for(const type of ['employment','accident'] as const)assert.equal(resolveEmployeeInsurance(notices,employee,'2026-10',type).status,'unbilled');
 const result=calculateLaborMonth({employee,project,month:'2026-10',asOfDate:'2026-11-25',notices});assert.equal(result.employerInsurance,355000);assert.equal(result.amount,671000);assert.deepEqual(result.issues,[]);
 for(const type of ['employment','accident'] as const){assert.equal(resolveEmployeeInsurance(notices.filter(n=>n.type!==type),employee,'2026-10',type).status,'missing');assert.equal(resolveEmployeeInsurance(notices,employee,'2026-11',type).status,'missing');}
});

test('직원 연결이 끊긴 같은 이름 행과 건강·연금 누락은 고용·산재 미고지0원으로 숨기지 않는다',()=>{
 for(const type of ['employment','accident'] as const){const source=sources.find(s=>s.type===type)!;const broken=notices.map(n=>n.type===type?{...n,entries:[{employeeId:'qa-old-id',employeeName:employee.name,source}]}:n);assert.equal(resolveEmployeeInsurance(broken,employee,'2026-10',type).status,'missing');}
 for(const type of ['health','pension'] as const)assert.equal(resolveEmployeeInsurance(notices.map(n=>n.type===type?{...n,entries:[]}:n),employee,'2026-10',type).status,'missing');
});

test('DB 조회자도 동일한 누락 규칙을 쓰고 권한·원본·함수 설정은 보존한다',async()=>{
 const db=new PGlite();try{
  await db.exec(`create role anon;create role authenticated;create schema auth;
  create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
  create function public.binder_has_role(roles text[]) returns boolean language sql as $$select current_setting('test.role',true)=any(roles)$$;
  create table app_state(id int,payload jsonb,updated_at timestamptz);
  create table hr_insurance_documents(id uuid,version int,month text,insurance_type text,entries jsonb,is_current boolean);
  create table hr_employee_profiles(employee_id text,profile jsonb);
  select set_config('test.uid','00000000-0000-0000-0000-000000000001',false),set_config('test.role','viewer',false);`);
  const time='2026-11-25T00:00:00Z';await db.query('insert into app_state values(1,$1,$2)',[JSON.stringify({employees:[employee],projects:[project]}),time]);
  for(const [i,n] of notices.entries())await db.query('insert into hr_insurance_documents values($1,1,$2,$3,$4,true)',['00000000-0000-0000-0000-00000000000'+(i+1),n.month,n.type,JSON.stringify(n.entries)]);
  await db.exec(readFileSync(new URL('../supabase/migrations/20261029_hr_normal_month_forecast.sql',import.meta.url),'utf8').replace("today date:=(now() at time zone 'Asia/Seoul')::date","today date:=date '2026-11-25'"));
  await db.exec('revoke all on function binder_hr_labor_amounts(timestamptz) from public,anon;grant execute on function binder_hr_labor_amounts(timestamptz) to authenticated;');
  const before=(await db.query<{result:LaborMatrix}>('select binder_hr_labor_amounts($1) result',[time])).rows[0].result;assert.equal(before[project.id][employee.id]['2026-10'].amount,null);
  const snapshot=async()=>JSON.stringify((await db.query('select (select jsonb_agg(t) from app_state t) workspace,(select jsonb_agg(t) from hr_insurance_documents t) notices,(select jsonb_agg(t) from hr_employee_profiles t) profiles')).rows);
  const rowsBefore=await snapshot(),attributes=(await db.query("select proacl,proowner,proconfig,prosecdef,provolatile from pg_proc where oid='binder_hr_labor_amounts(timestamptz)'::regprocedure")).rows;
  const migration=readFileSync(new URL('../supabase/migrations/20261125_posted_employment_omission.sql',import.meta.url),'utf8');await db.exec(migration);await db.exec(migration);
  await db.exec(readFileSync(new URL('../supabase/migrations/20261125_deferred_insurance_forecast.sql',import.meta.url),'utf8'));
  assert.equal(await snapshot(),rowsBefore);assert.deepEqual((await db.query("select proacl,proowner,proconfig,prosecdef,provolatile from pg_proc where oid='binder_hr_labor_amounts(timestamptz)'::regprocedure")).rows,attributes);
  const after=(await db.query<{result:LaborMatrix}>('select binder_hr_labor_amounts($1) result',[time])).rows[0].result;
  for(const month of ['2026-10','2026-11']){const local=calculateLaborMonth({employee,project,month,asOfDate:'2026-11-25',notices}),remote=after[project.id][employee.id][month];for(const field of ['amount','executableAmount','forecast','kind','rate'] as const)assert.equal(remote[field],local[field]);}
  await db.exec('set role anon');await assert.rejects(db.query('select binder_hr_labor_amounts($1)',[time]));
 }finally{await db.close();}
});
