type LaborMatrix=Record<string,Record<string,Record<string,import('../app/hr/labor-engine.ts').LaborMonthResult>>>;
import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as XLSX from 'xlsx';
import { inspectInsuranceWorkbook,noticeFromWorkbook,parseInsuranceSheets } from '../app/hr/insurance-workbook.ts';
import { INSURANCE_TYPES,type InsuranceNotice,type InsuranceType,type NoticeAmounts } from '../app/hr/insurance.ts';
import { calculateLaborMonth,type LaborProject } from '../app/hr/labor-engine.ts';
import { calculatePayroll } from '../app/hr/payroll.ts';
import { priorRetirementMatcher } from '../app/hr/workbook-employees.ts';
import { registerWorkbook,type WorkbookRepository } from '../app/hr/workbook-registration.ts';

// Employment v2 stores the first non-working month: this person works in July.
const employee={id:'departing',name:'검토가람',joined:'2030-01',left:'2030-08',salaries:{'2030-07':3000,'2030-08':3000,'2030-09':3000}};
const active={...employee,id:'active',name:'검토나래',left:null},employees=[employee,active];
const labels:Record<InsuranceType,string>={health:'건강',pension:'연금',employment:'고용',accident:'산재'};
const sources:Record<InsuranceType,NoticeAmounts>={
 health:{type:'health',healthBilledTotal:120,careBilledTotal:16},
 pension:{type:'pension',employee:80,employer:90},
 employment:{type:'employment',employeeUnemployment:10,employerUnemployment:12,employerSupport:4},
 accident:{type:'accident',billedEmployerTotal:21,wageClaimIncluded:0},
};
function sheet(type:InsuranceType,names:string[],badFirst=false){
 const headers:Record<InsuranceType,string[][]>={
  health:[['성명','건강보험 고지보험료','요양보험 고지보험료']],
  pension:[['성명','근로자기여금(원)','사용자부담금(원)']],
  employment:[['성명','산정보험료(해당월①)','','','재산정보험료(해당년도②)','','','보험료합계(①+②+③)','',''],['성명',...Array.from({length:3},()=>['근로자실업급여보험료','사업주실업급여보험료','사업주고안직능보험료']).flat()]],
  accident:[['성명','보험료합계(①+②+③)']],
 };
 const values:Record<InsuranceType,number[]>={health:[120,16],pension:[80,90],employment:[901,902,903,801,802,803,10,12,4],accident:[21]};
 return {name:'내역',rows:[...headers[type],...names.map((name,index)=>[name,...values[type].map(v=>badFirst&&index===0?'검사하지 않을 정산':v)])]};
}
for(const type of INSURANCE_TYPES)for(const extension of ['csv','xls','xlsx'] as const){
 test(`${type} ${extension}: retain last working month, skip duplicate rows from first non-working month`,async()=>{
  for(const month of ['2030-07','2030-08','2030-09']){
   const after=month>='2030-08',names=after?[employee.name,employee.name,active.name]:[employee.name,active.name];
   const ws=XLSX.utils.aoa_to_sheet(sheet(type,names,after).rows),wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'내역');
   const bytes=extension==='csv'?new TextEncoder().encode(XLSX.utils.sheet_to_csv(ws)):new Uint8Array(XLSX.write(wb,{type:'array',bookType:extension==='xls'?'biff8':'xlsx'}));
   const read=await inspectInsuranceWorkbook(new File([bytes],`${labels[type]} ${month.replace('-','').slice(2)}.${extension}`));
   const parsed={...parseInsuranceSheets(read.sheets,month,type,{skipName:priorRetirementMatcher(month,employees,[])}),hash:read.hash};
   assert.equal(parsed.skippedInactive||0,after?2:0);assert.equal(parsed.people.length,after?1:2);
   for(const person of parsed.people)assert.deepEqual(person.source,sources[type]);
   const mapping=Object.fromEntries(parsed.people.map(p=>[p.key,employees.find(e=>e.name===p.name)!.id]));
   const saved=noticeFromWorkbook(parsed,mapping,employees,1);assert.deepEqual(saved.entries.map(e=>e.employeeId),after?['active']:['departing','active']);
   // No duplicate suppression for the employee who is still working in July.
   if(!after)assert.throws(()=>parseInsuranceSheets([sheet(type,[employee.name,employee.name,active.name])],month,type,{skipName:priorRetirementMatcher(month,employees,[])}));
  }
 });
}

test('all four registration paths preserve last-month amounts and never write an all-inactive later file',async()=>{
 for(const type of INSURANCE_TYPES){
  const stored:InsuranceNotice[]=[];let writes=0;
  const repository:WorkbookRepository={load:async()=>structuredClone(stored),loadNames:async()=>[],save:async(notice,version)=>{assert.equal(version,0);stored.push(structuredClone(notice));writes++;return notice;}};
  for(const month of ['2030-07','2030-08']){
   const book={...parseInsuranceSheets([sheet(type,[employee.name])],month,type,{skipName:priorRetirementMatcher(month,employees,[])}),hash:'b'.repeat(64)};
   const result=await registerWorkbook({workbook:book,employees,repository,active:()=>true,onNotices:()=>{},review:async()=>assert.fail('Exact identity must not need review')});
   assert.equal(result,month==='2030-07'?'saved':'skipped');
  }
  assert.equal(writes,1);assert.equal(stored[0].month,'2030-07');assert.deepEqual(stored[0].entries[0].source,sources[type]);
 }
});

function notices(month:string):InsuranceNotice[]{return INSURANCE_TYPES.map(type=>({id:month+'-'+type,version:1,month,type,uploadedAt:'2030-07-31T00:00:00Z',sourceHash:'c'.repeat(64),entries:[{employeeId:employee.id,employeeName:employee.name,source:sources[type]}]}));}
const project:LaborProject={id:'boundary-project',start:'2030-07',end:'2030-09',status:'참여중',multiplier:false,laborMethod:'actual-insurance',phases:[{id:'boundary-phase',start:'2030-07',end:'2030-09'}],allocations:[{employeeId:employee.id,kind:'현금',rates:{'2030-07':100,'2030-08':100,'2030-09':100}}]};
const employment={hireDate:'2030-01-01',lastWorkingDate:'2030-07-31'};
test('payroll and labor retain all four premiums in last working month, exclude later even with legacy notice entries',()=>{
 const all=['2030-07','2030-08','2030-09'].flatMap(notices),snapshot=structuredClone({employee,all});
 const payroll=calculatePayroll(employee,'2030-07',all,undefined),labor=calculateLaborMonth({employee,project,month:'2030-07',asOfDate:'2030-09-30',notices:all,employment});
 assert.equal(payroll.status,'ready');assert.equal(payroll.employeeInsurance,226);assert.equal(payroll.employerInsurance,263);assert.equal(labor.employerInsurance,263);assert.equal(labor.amount,3000263);
 for(const month of ['2030-08','2030-09']){
  const pay=calculatePayroll(employee,month,all,undefined),cost=calculateLaborMonth({employee,project,month,asOfDate:'2030-09-30',notices:all,employment});
  assert.equal(pay.status,'inactive');assert.equal(pay.gross,0);assert.equal(pay.net,0);assert.equal(cost.rate,0);assert.equal(cost.amount,0);assert.equal(cost.employerInsurance,0);
 }
 assert.deepEqual({employee,all},snapshot);
});

test('viewer DB calculation agrees at retirement boundary without changing rows or permissions',async()=>{
 const db=new PGlite();try{
  await db.exec(`create role anon;create role authenticated;create schema auth;
   create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
   create function public.binder_has_role(roles text[]) returns boolean language sql as $$select current_setting('test.role',true)=any(roles)$$;
   create table app_state(id int,payload jsonb,updated_at timestamptz);
   create table hr_insurance_documents(id uuid,version int,month text,insurance_type text,entries jsonb,is_current boolean);
   create table hr_employee_profiles(employee_id text,profile jsonb);
   select set_config('test.uid','00000000-0000-0000-0000-000000000001',false),set_config('test.role','viewer',false);`);
  const time='2030-09-30T00:00:00Z';await db.query('insert into app_state values(1,$1,$2)',[JSON.stringify({employees:[employee],projects:[project]}),time]);
  await db.query('insert into hr_employee_profiles values($1,$2)',[employee.id,JSON.stringify(employment)]);
  for(const [i,n] of ['2030-07','2030-08','2030-09'].flatMap(notices).entries())await db.query('insert into hr_insurance_documents values($1,1,$2,$3,$4,true)',['00000000-0000-0000-0000-'+String(i+1).padStart(12,'0'),n.month,n.type,JSON.stringify(n.entries)]);
  await db.exec(readFileSync(new URL('../supabase/migrations/20261029_hr_normal_month_forecast.sql',import.meta.url),'utf8').replace("today date:=(now() at time zone 'Asia/Seoul')::date","today date:=date '2030-09-30'"));
  for(const name of ['20261125_posted_employment_omission.sql','20261125_deferred_insurance_forecast.sql'])await db.exec(readFileSync(new URL('../supabase/migrations/'+name,import.meta.url),'utf8'));
  await db.exec('revoke all on function binder_hr_labor_amounts(timestamptz) from public,anon;grant execute on function binder_hr_labor_amounts(timestamptz) to authenticated;');
  const snapshot=async()=>JSON.stringify((await db.query('select (select jsonb_agg(t) from app_state t) workspace,(select jsonb_agg(t) from hr_insurance_documents t) notices,(select jsonb_agg(t) from hr_employee_profiles t) profiles')).rows),before=await snapshot();
  const result=(await db.query<{result:LaborMatrix}>('select binder_hr_labor_amounts($1) result',[time])).rows[0].result;
  for(const month of ['2030-07','2030-08','2030-09']){
   const local=calculateLaborMonth({employee,project,month,asOfDate:'2030-09-30',notices:['2030-07','2030-08','2030-09'].flatMap(notices),employment}),remote=result[project.id][employee.id][month];
   for(const key of ['amount','rate','kind','executableAmount','forecast'] as const)assert.equal(remote[key],local[key]);
  }
  assert.equal(await snapshot(),before);await db.exec('set role anon');await assert.rejects(db.query('select binder_hr_labor_amounts($1)',[time]));
 }finally{await db.close();}
});
