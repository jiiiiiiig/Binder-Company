type LaborMatrix=Record<string,Record<string,Record<string,import('../app/hr/labor-engine.ts').LaborMonthResult>>>;
import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { resolveEmployeeInsurance,type InsuranceNotice } from '../app/hr/insurance.ts';
import { calculateLaborMonth,summarizePayrollMonth } from '../app/hr/labor-engine.ts';
import { insuranceForecastForMonth } from '../app/hr/payroll-settings.ts';
import { calculatePayroll } from '../app/hr/payroll.ts';
import { researcherData } from '../app/hr/researcher-data.ts';
const months=['2026-10','2026-11','2026-12'];
const employee={id:'qa-a',name:'검토직원',joined:'2026-10',left:null,salaries:Object.fromEntries(months.map(k=>[k,3000]))};
const project={id:'qa-p',alias:'계산검토',start:months[0],end:months[2],status:'참여중',multiplier:false,laborMethod:'actual-insurance' as const,phases:[{id:'year',start:months[0],end:months[2]}],allocations:[{employeeId:employee.id,kind:'현금' as const,rates:Object.fromEntries(months.map(k=>[k,20]))}]};
const sources=[{type:'health' as const,healthBilledTotal:100660,careBilledTotal:13220},{type:'pension' as const,employee:133000,employer:133000},{type:'employment' as const,employeeUnemployment:25200,employerUnemployment:25200,employerSupport:7000},{type:'accident' as const,billedEmployerTotal:21000,wageClaimIncluded:2520}];
const docs:InsuranceNotice[]=sources.map((source,i)=>({id:'qa-'+i,version:1,month:months[0],type:source.type,uploadedAt:'2026-10-20',sourceHash:'a'.repeat(64),entries:i<2?[{employeeId:employee.id,employeeName:employee.name,source}]:[]}));
const payroll=(k:string,notices=docs,e=employee)=>calculatePayroll(e,k,notices,undefined);
const labor=(k:string,notices=docs,e=employee)=>calculateLaborMonth({employee:e,project,month:k,asOfDate:'2026-11-25',notices});
test('고지누락10월0→11월미고지이월2개월→12월정상1개월: 급여·과제·현금합·출력 일치와 원본보존',()=>{
 const before=JSON.stringify({employee,project,docs});const values=months.map(k=>payroll(k));
 assert.deepEqual(values.map(x=>x.employerInsurance),[246880,353280,300080]);
 assert.deepEqual(values.map(x=>x.employeeInsurance),[246880,297280,272080]);
 assert.deepEqual(values.map(x=>x.status),['ready','ready','ready']);
 assert.deepEqual(values[1].insuranceForecastMonths,['2026-10','2026-11']);
 const exported=researcherData({project,phase:{start:months[0],end:months[2],label:'1차년도'},employees:[employee],notices:docs,profiles:[],asOfDate:'2026-11-25',final:false});
 for(const [i,k] of months.entries()){
  assert.equal(labor(k).employerInsurance,values[i].employerInsurance);
  assert.equal(exported.blocks[0].cells[i][2].cached,values[i].employerInsurance);
  const sum=summarizePayrollMonth({employees:[employee],projects:[project],month:k,laborFor:(_,e,m)=>labor(m,docs,e)});
  assert.equal(sum.cash,labor(k).amount);assert.equal(sum.insuranceZeroApplied,false);
 }
 assert.equal(JSON.stringify({employee,project,docs}),before);
});
test('과거급여·비과세 기준을 각각 적용하고 수정즉시 합계가 바뀌며 과거기준없으면 임의2배금지',()=>{
 const changed={...employee,salaries:{...employee.salaries,'2026-11':4000}};
 assert.equal(payroll('2026-11',docs,changed).employerInsurance,460460);
 assert.notEqual(labor('2026-11',docs,changed).amount,labor('2026-11').amount);
 const profile={employeeId:employee.id,version:1,effective:{'2026-11':{mealExempt:200000,childcareExempt:200000,dependents:1,eligibleChildren:0}}};
 const input=insuranceForecastForMonth(4000,'2026-11',profile,changed.salaries)!;
 assert.equal(input.basisByMonth?.['2026-10'],2800000);assert.equal(input.basisWon,3600000);
 const missing={...employee,salaries:{'2026-11':3000,'2026-12':3000}};
 assert.equal(payroll('2026-11',docs,missing).employerInsurance,null);
 assert.ok(labor('2026-11',docs,missing).payrollAmount!>0);
});
test('실제0·소급·환급은 예상보다우선, 면제와 잘못된이름연결도 유지',()=>{
 for(const multiplier of [0,2,-1]){
  const actual=docs.map((n,i)=>({...n,id:'nov-'+i,month:'2026-11',entries:[{employeeId:employee.id,employeeName:employee.name,source:Object.fromEntries(Object.entries(sources[i]).map(([k,v])=>[k,k==='type'?v:(v as number)*multiplier])) as typeof sources[number]}]}));
  assert.equal(payroll('2026-11',[...docs,...actual]).employerInsurance,300080*multiplier);
  assert.equal(payroll('2026-12',[...docs,...actual]).employerInsurance,multiplier===0?0:300080);
 }
 const exempt={...employee,insuranceExemptions:['employment','accident']};
 assert.equal(payroll('2026-11',docs,exempt).employerInsurance,246880);
 const broken=docs.map((n,i)=>i<2?n:{...n,entries:[{employeeId:'old-id',employeeName:employee.name,source:sources[i]}]});
 assert.equal(payroll('2026-11',broken).employerInsurance,null);
});
test('연속미고지는첫다음달에만이월하고 고지서자체가없으면 과거부담금을만들지않음',()=>{
 const e={...employee,salaries:{...employee.salaries,'2027-01':3000}};
 const twice=[...docs,...docs.filter(n=>n.type==='employment'||n.type==='accident').map(n=>({...n,id:'nov-'+n.id,month:'2026-11'}))];
 for(const type of ['employment','accident'] as const){
  const input=insuranceForecastForMonth(3000,'2026-12',undefined,e.salaries);
  const resolution=resolveEmployeeInsurance(twice,e,'2026-12',type,input);assert.equal(resolution.status,'forecast');
  assert.deepEqual(resolution.forecastMonths,months);
  const later=resolveEmployeeInsurance(twice,e,'2027-01',type,insuranceForecastForMonth(3000,'2027-01',undefined,e.salaries));
  if(later.status!=='missing')assert.deepEqual(later.forecastMonths,['2027-01']);else assert.fail();
  const none=resolveEmployeeInsurance([],e,'2026-11',type,insuranceForecastForMonth(3000,'2026-11',undefined,e.salaries));
  if(none.status!=='missing')assert.deepEqual(none.forecastMonths,['2026-11']);else assert.fail();
 }
});
test('미확인보험만0원으로현금합표시, 확인자료입력시재계산, 기본급누락은별도차단',()=>{
 const absent=docs.filter(n=>n.type!=='health');const result=labor('2026-11',absent);
 assert.equal(result.amount,null);assert.equal(result.executableAmount,null);assert.equal(result.payrollAmount,647880);
 const summary=(notices:InsuranceNotice[])=>summarizePayrollMonth({employees:[employee],projects:[project],month:'2026-11',laborFor:(_,e,k)=>labor(k,notices,e)});
 assert.equal(summary(absent).cash,647880);assert.equal(summary(absent).insuranceZeroApplied,true);assert.equal(summary(docs).cash,670656);
 const salaryMissing={...employee,salaries:{}};assert.equal(labor('2026-11',absent,salaryMissing).payrollAmount,undefined);
});
test('DB조회자와편집자·로컬 동일, 함수권한·설정·자료보존과 재실행 안전',async()=>{
 const db=new PGlite();try{
  await db.exec(`create role anon;create role authenticated;create schema auth;
   create function auth.uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;
   create function binder_has_role(roles text[]) returns boolean language sql as $$select current_setting('test.role',true)=any(roles)$$;
   create table app_state(id int,payload jsonb,updated_at timestamptz);create table hr_insurance_documents(id uuid,version int,month text,insurance_type text,entries jsonb,is_current boolean);create table hr_employee_profiles(employee_id text,profile jsonb);`);
  const stamp='2026-11-25T00:00:00Z';await db.query('insert into app_state values(1,$1,$2)',[JSON.stringify({employees:[employee],projects:[project]}),stamp]);
  for(const [i,n] of docs.entries())await db.query('insert into hr_insurance_documents values($1,1,$2,$3,$4,true)',['00000000-0000-0000-0000-00000000000'+(i+1),n.month,n.type,JSON.stringify(n.entries)]);
  await db.exec(readFileSync(new URL('../supabase/migrations/20261029_hr_normal_month_forecast.sql',import.meta.url),'utf8').replace("today date:=(now() at time zone 'Asia/Seoul')::date","today date:=date '2026-11-25'"));
  await db.exec('revoke all on function binder_hr_labor_amounts(timestamptz) from public,anon;grant execute on function binder_hr_labor_amounts(timestamptz) to authenticated;');
  await db.exec(readFileSync(new URL('../supabase/migrations/20261125_posted_employment_omission.sql',import.meta.url),'utf8'));
  const snap=async()=>JSON.stringify((await db.query('select (select jsonb_agg(t) from app_state t) workspace,(select jsonb_agg(t) from hr_insurance_documents t) notices,(select jsonb_agg(t) from hr_employee_profiles t) profiles')).rows);
  const before=await snap(),attrs=(await db.query("select proacl,proowner,proconfig,prosecdef,provolatile from pg_proc where oid='binder_hr_labor_amounts(timestamptz)'::regprocedure")).rows;
  const sql=readFileSync(new URL('../supabase/migrations/20261125_deferred_insurance_forecast.sql',import.meta.url),'utf8');await db.exec(sql);await db.exec(sql);
  assert.equal(await snap(),before);assert.deepEqual((await db.query("select proacl,proowner,proconfig,prosecdef,provolatile from pg_proc where oid='binder_hr_labor_amounts(timestamptz)'::regprocedure")).rows,attrs);
  for(const role of ['viewer','admin']){
   await db.query("select set_config('test.role',$1,false)",[role]);const remote=(await db.query<{result:LaborMatrix}>('select binder_hr_labor_amounts($1) result',[stamp])).rows[0].result;
   for(const k of months)for(const field of ['amount','executableAmount','forecast','kind','rate'] as const)assert.equal(remote[project.id][employee.id][k][field],labor(k)[field]);
  }
  await db.exec("delete from hr_insurance_documents where insurance_type='health'");
  const remote=(await db.query<{result:LaborMatrix}>('select binder_hr_labor_amounts($1) result',[stamp])).rows[0].result;
  assert.equal(remote[project.id][employee.id]['2026-11'].payrollAmount,labor('2026-11',docs.filter(n=>n.type!=='health')).payrollAmount);
  await db.exec('set role anon');await assert.rejects(db.query('select binder_hr_labor_amounts($1)',[stamp]));
 }finally{await db.close();}
});
