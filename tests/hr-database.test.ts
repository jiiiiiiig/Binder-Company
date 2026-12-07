type DocumentRow={id:string;version:number;entries:import('../app/hr/insurance.ts').InsuranceNotice['entries'];source_hash:string;created_at:string};
type LaborMatrix=Record<string,Record<string,Record<string,import('../app/hr/labor-engine.ts').LaborMonthResult>>>;
import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { forecastNoticeAmounts } from '../app/hr/insurance-forecast.ts';
import { contributionTotals,resolveInsurance,splitNoticeAmounts,type InsuranceNotice,type NoticeAmounts } from '../app/hr/insurance.ts';
import { calculateLaborMonth,type LaborProject } from '../app/hr/labor-engine.ts';

test('HR DB: 권한·이력·중복·경합·조회자 계산을 격리 PostgreSQL에서 검증',async()=>{
 const db=new PGlite();
 try{
 await db.exec(`create role anon;create role authenticated;create schema auth;
 create table auth.users(id uuid primary key);
 insert into auth.users values('00000000-0000-0000-0000-000000000001');
 create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
 create function auth.jwt() returns jsonb language sql as $$select jsonb_build_object('email','operator@example.invalid')$$;
 create function public.binder_has_role(roles text[]) returns boolean language sql as $$select current_setting('test.role',true)=any(roles)$$;
 grant usage on schema auth to authenticated;grant execute on all functions in schema auth to authenticated;
 create table public.app_state(id integer primary key,payload jsonb,updated_at timestamptz);
 select set_config('test.uid','00000000-0000-0000-0000-000000000001',false),set_config('test.role','admin',false);`);
 const employee={id:'QA-1',name:'가상직원',joined:'2024-01',left:null,salaries:{'2026-09':3000,'2026-10':3000}};
 const project={id:'QA-P',start:'2026-09',end:'2026-10',status:'참여중',multiplier:false,laborMethod:'actual-insurance' as const,includeRetirement:false,
  phases:[{id:'phase1',start:'2026-09',end:'2026-10'}],allocations:[{employeeId:'QA-1',kind:'MIX' as const,youthNew:true,rates:{},monthKinds:{'2026-09':'현물' as const}}]};
 await db.query('insert into app_state values(1,$1,$2)',[JSON.stringify({employees:[employee],projects:[project]}),'2026-10-27T00:00:00Z']);
 for(const name of ['insurance','profiles','labor_read'])await db.exec(readFileSync(new URL(`../supabase/migrations/20261027_hr_${name}.sql`,import.meta.url),'utf8'));
 await db.exec(readFileSync(new URL('../supabase/migrations/20261028_hr_retirement_automatic.sql',import.meta.url),'utf8'));
 await db.exec(readFileSync(new URL('../supabase/migrations/20261028_hr_insurance_usability.sql',import.meta.url),'utf8'));
 const sources:NoticeAmounts[]=[{type:'health',healthBilledTotal:200000,careBilledTotal:20000},{type:'pension',employee:135000,employer:135000},{type:'employment',employeeUnemployment:9000,employerUnemployment:9000,employerSupport:3000},{type:'accident',billedEmployerTotal:10000,wageClaimIncluded:1000}];
 const notices:InsuranceNotice[]=[];
 for(const source of sources){
  const entries=[{employeeId:'QA-1',employeeName:'IGNORED',sourceRow:'row-1',source}];
  const args=['2026-09',source.type,'a'.repeat(64),JSON.stringify(entries),0];
  const row=(await db.query<{n:DocumentRow}>('select binder_save_insurance($1,$2,$3,$4,$5) as n',args)).rows[0];
  assert.equal(row.n.entries[0].employeeName,'가상직원');
  await db.query('select binder_save_insurance($1,$2,$3,$4,$5)',args);
  await assert.rejects(db.query('select binder_save_insurance($1,$2,$3,$4,$5)',[...args.slice(0,2),'b'.repeat(64),args[3],0]),/다른 사용자/);
  notices.push({id:row.n.id,type:source.type,month:'2026-09',version:1,sourceHash:'a'.repeat(64),uploadedAt:row.n.created_at,entries:row.n.entries});
 }
 assert.equal((await db.query<{n:number}>('select count(*)::integer as n from hr_audit')).rows[0].n,4);
 const profile={hireDate:'2025-10-15',effective:{'2026-01':{mealExempt:200000,childcareExempt:0,dependents:1,eligibleChildren:0}}};
 await db.query('select binder_save_hr_profile($1,$2,$3)',['QA-1',JSON.stringify(profile),0]);
 await assert.rejects(db.query('select binder_save_hr_profile($1,$2,$3)',['QA-1',JSON.stringify({...profile,hireDate:'2025-09-15'}),0]),/먼저 저장/);
 const snapshot=async()=>JSON.stringify((await db.query(`select
  (select jsonb_agg(t order by id) from app_state t) app,
  (select jsonb_agg(t order by id) from hr_insurance_documents t) documents,
  (select jsonb_agg(t order by employee_id) from hr_employee_profiles t) profiles,
  (select jsonb_agg(t order by id) from hr_audit t) audit`)).rows);
 const beforeMigration=await snapshot();
 await db.exec(readFileSync(new URL('../supabase/migrations/20261029_hr_personal_health_amounts.sql',import.meta.url),'utf8'));
 await db.exec(readFileSync(new URL('../supabase/migrations/20261029_hr_normal_month_forecast.sql',import.meta.url),'utf8'));
 assert.equal(await snapshot(),beforeMigration,'계산 함수 교체는 고지 원금·급여·개인 설정·이력을 재작성하지 않음');
 await db.exec(`select set_config('test.role','viewer',false);set role authenticated;`);
 assert.equal((await db.query('select * from hr_insurance_documents')).rows.length,0);
 assert.equal((await db.query('select * from hr_employee_profiles')).rows.length,0);
 assert.equal((await db.query('select * from hr_audit')).rows.length,0);
 await assert.rejects(db.query('select binder_save_hr_profile($1,$2,$3)',['QA-1',JSON.stringify(profile),1]),/권한/);
 const result:{costs:LaborMatrix}=(await db.query<{costs:LaborMatrix}>('select binder_hr_labor_amounts($1) as costs',['2026-10-27T00:00:00Z'])).rows[0];
 const now=(await db.query<{d:string}>(`select to_char(now() at time zone 'Asia/Seoul','YYYY-MM-DD') as d`)).rows[0].d;
 for(const month of ['2026-09','2026-10']){
  const local=calculateLaborMonth({project,employee,month,asOfDate:now,notices,employment:profile}),remote=result.costs['QA-P']['QA-1'][month];
  for(const field of ['amount','executableAmount','forecast','kind','rate'] as const)assert.equal(remote[field],local[field],`${month}:${field}`);
  assert.equal(remote.amount,month==='2026-09'?3627000:3550080,'실제 고지 원액 또는 정상 1개월 예측과 직원별 퇴직급여가 적용됨');
  assert.equal('employerInsurance'in remote,false);assert.equal('hireDate'in remote,false);
 }
 await assert.rejects(db.query('select binder_hr_labor_amounts($1)',['2026-10-26T00:00:00Z']),/최신 과제/);
 await db.exec(`reset role;select set_config('test.role','admin',false);`);
 const ceo={...employee,id:'2',name:'SYNTHETIC_PERSON_1',insuranceExemptions:['employment','accident'],joined:'2020-01'},ceoProject={...project,allocations:[{employeeId:'2',kind:'현금' as const,youthNew:true,rates:{}}]};
 await db.query('update app_state set payload=$1 where id=1',[JSON.stringify({employees:[ceo],projects:[ceoProject]})]);
 const ceoNotices=notices.filter(n=>n.type==='health'||n.type==='pension').map(n=>({...n,entries:n.entries.map(e=>({...e,employeeId:'2',employeeName:'SYNTHETIC_PERSON_1'}))}));
 for(const n of ceoNotices)await db.query('update hr_insurance_documents set entries=$1 where insurance_type=$2',[JSON.stringify(n.entries),n.type]);
 const ceoRemote:{costs:LaborMatrix}=(await db.query<{costs:LaborMatrix}>('select binder_hr_labor_amounts($1) as costs',['2026-10-27T00:00:00Z'])).rows[0];
 for(const month of ['2026-09','2026-10']){
  const local=calculateLaborMonth({project:ceoProject,employee:ceo,month,asOfDate:now,notices:ceoNotices}),remote=ceoRemote.costs['QA-P']['2'][month];
  for(const field of ['amount','executableAmount','forecast','kind','rate'] as const)assert.equal(remote[field],local[field],`대표자·입사월:${month}:${field}`);
 }
 await db.exec(`reset role;select set_config('test.role','editor',false);set role authenticated;`);
 assert.equal((await db.query('select * from hr_insurance_documents')).rows.length,4);
 await assert.rejects(db.exec(`update hr_insurance_documents set version=99`),/permission denied/);
 await db.exec(`reset role;select set_config('test.role','unknown',false);set role authenticated;`);
 await assert.rejects(db.query('select binder_hr_labor_amounts($1)',['2026-10-27T00:00:00Z']),/권한/);
 await db.exec(`reset role;select set_config('test.role','admin',false);`);
 const newcomer={...employee,id:'QA-NEW',name:'가상신규직원',joined:'2026-09'};
 const newcomerProject={...project,allocations:[{employeeId:newcomer.id,kind:'현금' as const,youthNew:true,rates:{}}]};
 await db.query('update app_state set payload=$1 where id=1',[JSON.stringify({employees:[newcomer],projects:[newcomerProject]})]);
 const absentNotices=notices.map(n=>({...n,entries:[]}));
 const beforeDouble:{costs:LaborMatrix}=(await db.query<{costs:LaborMatrix}>('select binder_hr_labor_amounts($1) as costs',['2026-10-27T00:00:00Z'])).rows[0];
 const firstLocal=calculateLaborMonth({project:newcomerProject,employee:newcomer,month:'2026-09',asOfDate:now,notices:absentNotices});
 assert.equal(firstLocal.amount,3000000,'입사월 고지서는 존재하되 직원 행이 없으면 회사보험료 0원');
 for(const field of ['amount','executableAmount','forecast','kind','rate'] as const)assert.equal(beforeDouble.costs['QA-P'][newcomer.id]['2026-09'][field],firstLocal[field],`취득신고지연:${field}`);
 assert.equal(beforeDouble.costs['QA-P'][newcomer.id]['2026-10'].amount,null,'입사월 이후 직원 누락을 0원으로 전파하지 않음');
 const doubled:NoticeAmounts[]=sources.map(source=>source.type==='health'?{...source,healthBilledTotal:source.healthBilledTotal*2,careBilledTotal:source.careBilledTotal*2}
  :source.type==='pension'?{...source,employee:source.employee*2,employer:source.employer*2}
  :source.type==='employment'?{...source,employeeUnemployment:source.employeeUnemployment*2,employerUnemployment:source.employerUnemployment*2,employerSupport:source.employerSupport*2}
  :{...source,billedEmployerTotal:source.billedEmployerTotal*2,wageClaimIncluded:source.wageClaimIncluded*2});
 const doubledNotices:InsuranceNotice[]=[];
 for(const source of doubled){
  const entries=[{employeeId:newcomer.id,employeeName:newcomer.name,sourceRow:'row-1',source}];
  const row=(await db.query<{n:DocumentRow}>('select binder_save_insurance($1,$2,$3,$4,$5) as n',['2026-10',source.type,'c'.repeat(64),JSON.stringify(entries),0])).rows[0].n;
  doubledNotices.push({id:row.id,type:source.type,month:'2026-10',version:row.version,sourceHash:row.source_hash,uploadedAt:row.created_at,entries:row.entries});
 }
 const afterDouble:{costs:LaborMatrix}=(await db.query<{costs:LaborMatrix}>('select binder_hr_labor_amounts($1) as costs',['2026-10-27T00:00:00Z'])).rows[0];
 const secondLocal=calculateLaborMonth({project:newcomerProject,employee:newcomer,month:'2026-10',asOfDate:now,notices:[...absentNotices,...doubledNotices]});
 assert.equal(secondLocal.amount,3754000,'다음 달 2개월 고지분은 반분·분산하지 않고 실제 고지액 그대로 적용');
 for(const field of ['amount','executableAmount','forecast','kind','rate'] as const)assert.equal(afterDouble.costs['QA-P'][newcomer.id]['2026-10'][field],secondLocal[field],`두배고지:${field}`);
 assert.equal(afterDouble.costs['QA-P'][newcomer.id]['2026-09'].amount,3000000,'다음 달 고지가 입사월 0원을 소급 덮어쓰지 않음');
 await db.exec("delete from hr_insurance_documents where insurance_type='accident' and month='2026-09'");
 const missingFirst:{costs:LaborMatrix}=(await db.query<{costs:LaborMatrix}>('select binder_hr_labor_amounts($1) as costs',['2026-10-27T00:00:00Z'])).rows[0];
 assert.equal(missingFirst.costs['QA-P'][newcomer.id]['2026-09'].amount,null,'입사월이라도 고지서 자체가 없으면 0원으로 숨기지 않음');
 }finally{await db.close();}
});

test('HR DB: 정상 월 공식의 연도·상하한·끝수·개별 0원·환급·미확정 과거요율이 TypeScript와 일치',async()=>{
 const db=new PGlite();
 try{
  await db.exec('create role anon;create role authenticated;');
  const migration=readFileSync(new URL('../supabase/migrations/20261029_hr_normal_month_forecast.sql',import.meta.url),'utf8');
  await db.exec(migration.split('create or replace function public.binder_hr_labor_amounts')[0]+'commit;');
  const netZero:InsuranceNotice={id:'net-zero',month:'2024-02',type:'accident',version:1,uploadedAt:'2024-02-21',sourceHash:'f'.repeat(64),
   entries:[{employeeId:'ZERO',employeeName:'가상정산',source:{type:'accident',billedEmployerTotal:0,wageClaimIncluded:60}}]};
  const original=JSON.stringify(netZero);
  const actual=resolveInsurance([netZero],'ZERO','2024-02','accident',{basisWon:3000000});
  assert.equal(actual.status,'actual');
  assert.equal(actual.amounts.employerWageClaim,60);assert.equal(actual.amounts.employerAccident,-60);assert.equal(contributionTotals(actual.amounts).employer,0);
  const estimate=resolveInsurance([netZero],'ZERO','2024-03','accident',{basisWon:3000000});
  assert.equal(estimate.status,'forecast');
  assert.equal(estimate.amounts.employerAccident,0);assert.equal(estimate.amounts.employerWageClaim,0);assert.equal(contributionTotals(estimate.amounts).employer,0);
  assert.equal(JSON.stringify(netZero),original,'실제 0원 정산의 원본 세부금액은 그대로 보존');
  const sources:NoticeAmounts[]=[
   {type:'health',healthBilledTotal:400000,careBilledTotal:80000},{type:'health',healthBilledTotal:0,careBilledTotal:1},{type:'health',healthBilledTotal:-1,careBilledTotal:0},
   {type:'pension',employee:0,employer:1},{type:'pension',employee:1,employer:0},{type:'pension',employee:-1,employer:-1},
   {type:'employment',employeeUnemployment:1,employerUnemployment:1,employerSupport:1},{type:'employment',employeeUnemployment:1,employerUnemployment:0,employerSupport:1},
   {type:'employment',employeeUnemployment:0,employerUnemployment:-1,employerSupport:0},
   {type:'accident',billedEmployerTotal:1,wageClaimIncluded:1},{type:'accident',billedEmployerTotal:0,wageClaimIncluded:0},{type:'accident',billedEmployerTotal:0,wageClaimIncluded:1}];
  for(const month of ['2023-12','2024-01','2024-07','2025-06','2025-07','2026-06','2026-07','2027-01','2027-07','2028-01','2033-01','2034-01']){
   for(const basisWon of [-1,0,1,369999,410001,2800000,3001999,6370000,6590000,200000000]){
    for(const source of sources){
     const local=forecastNoticeAmounts(source,month,{basisWon});
     const expected=local===null?null:contributionTotals(splitNoticeAmounts(local).amounts).employer;
     const sql=(await db.query<{v:string|null}>('select binder_hr_normal_insurance($1,$2,$3,$4) as v',[month,source.type,basisWon,JSON.stringify(source)])).rows[0].v;
     assert.equal(sql===null?null:Number(sql),expected,`${month}:${basisWon}:${JSON.stringify(source)}`);
    }
   }
  }
 }finally{await db.close();}
});

test('HR DB: 실제 2개월 고지와 정상 월 예측 분리·비과세 적용월·0원·MIX·청년·권한·원본 보존',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create role anon;create role authenticated;create schema auth;
   create table auth.users(id uuid primary key);
   insert into auth.users values('00000000-0000-0000-0000-000000000001');
   create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
   create function auth.jwt() returns jsonb language sql as $$select jsonb_build_object('email','operator@example.invalid')$$;
   create function public.binder_has_role(roles text[]) returns boolean language sql as $$select current_setting('test.role',true)=any(roles)$$;
   grant usage on schema auth to authenticated;grant execute on all functions in schema auth to authenticated;
   create table public.app_state(id integer primary key,payload jsonb,updated_at timestamptz);
   select set_config('test.uid','00000000-0000-0000-0000-000000000001',false),set_config('test.role','admin',false);`);
  const employee={id:'NORMAL',name:'가상신규',joined:'2026-09',left:null,salaries:{'2026-09':3000,'2026-10':3000,'2026-11':3000,'2026-12':3600}};
  const zeroEmployee={...employee,id:'ZERO',name:'가상0원'};
  const project:LaborProject={id:'FORECAST',start:'2026-09',end:'2026-12',status:'참여중',multiplier:false,laborMethod:'actual-insurance' as const,
   phases:[{id:'P1',start:'2026-09',end:'2026-12'}],allocations:[
    {employeeId:employee.id,kind:'MIX' as const,youthNew:false,rates:{'2026-09':50,'2026-10':50,'2026-11':50,'2026-12':80},monthKinds:{'2026-11':'현물' as const}},
    {employeeId:zeroEmployee.id,kind:'현금' as const,youthNew:true,rates:{'2026-11':0}}]};
  const profiles={NORMAL:{hireDate:'2026-09-01',effective:{'2026-09':{mealExempt:200000,childcareExempt:0,dependents:1,eligibleChildren:0},'2026-12':{mealExempt:200000,childcareExempt:200000,dependents:1,eligibleChildren:0}}},
   ZERO:{hireDate:'2026-09-01',effective:{'2026-09':{mealExempt:200000,childcareExempt:0,dependents:1,eligibleChildren:0}}}};
  const stamp='2026-10-29T00:00:00Z';
  await db.query('insert into app_state values(1,$1,$2)',[JSON.stringify({employees:[employee,zeroEmployee],projects:[project]}),stamp]);
  for(const name of ['20261027_hr_insurance.sql','20261027_hr_profiles.sql','20261027_hr_labor_read.sql','20261028_hr_retirement_automatic.sql','20261028_hr_insurance_usability.sql','20261029_hr_personal_health_amounts.sql'])
   await db.exec(readFileSync(new URL(`../supabase/migrations/${name}`,import.meta.url),'utf8'));
  for(const [id,p] of Object.entries(profiles))await db.query('select binder_save_hr_profile($1,$2,$3)',[id,JSON.stringify(p),0]);
  const raw:NoticeAmounts[]=[{type:'health',healthBilledTotal:201320,careBilledTotal:26440},{type:'pension',employee:266000,employer:266000},
   {type:'employment',employeeUnemployment:50400,employerUnemployment:50400,employerSupport:14000},{type:'accident',billedEmployerTotal:42000,wageClaimIncluded:5400}];
  const zeroSources:NoticeAmounts[]=[{type:'health',healthBilledTotal:0,careBilledTotal:0},{type:'pension',employee:0,employer:0},
   {type:'employment',employeeUnemployment:0,employerUnemployment:0,employerSupport:0},{type:'accident',billedEmployerTotal:0,wageClaimIncluded:0}];
  const notices:InsuranceNotice[]=[];
  for(let i=0;i<raw.length;i++){
   // A registered joining-month notice contains only the explicitly-zero other worker.
   for(const month of ['2026-09','2026-10']){
    const entries=[...(month==='2026-10'?[{employeeId:employee.id,employeeName:employee.name,sourceRow:'row-1',source:raw[i]}]:[]),
     {employeeId:zeroEmployee.id,employeeName:zeroEmployee.name,sourceRow:'row-2',source:zeroSources[i]}];
    const row=(await db.query<{n:DocumentRow}>('select binder_save_insurance($1,$2,$3,$4,$5) as n',[month,raw[i].type,'d'.repeat(64),JSON.stringify(entries),0])).rows[0].n;
    notices.push({id:row.id,month,type:raw[i].type,version:row.version,sourceHash:row.source_hash,uploadedAt:row.created_at,entries:row.entries});
   }
  }
  const snapshot=async()=>JSON.stringify((await db.query(`select
   (select jsonb_agg(t order by id) from app_state t) app,
   (select jsonb_agg(t order by id) from hr_insurance_documents t) notices,
   (select jsonb_agg(t order by employee_id) from hr_employee_profiles t) profiles,
   (select jsonb_agg(t order by id) from hr_audit t) audit`)).rows);
  const before=await snapshot();
  await db.exec(readFileSync(new URL('../supabase/migrations/20261029_hr_normal_month_forecast.sql',import.meta.url),'utf8'));
  assert.equal(await snapshot(),before,'마이그레이션은 실제 고지·급여·프로필·감사 기록을 건드리지 않음');
  await db.exec(`select set_config('test.role','viewer',false);set role authenticated;`);
  await assert.rejects(db.query('select binder_hr_normal_insurance($1,$2,$3,$4)',['2026-11','health',2800000,JSON.stringify(raw[0])]),/permission denied/);
  const costs=(await db.query<{costs:LaborMatrix}>('select binder_hr_labor_amounts($1) as costs',[stamp])).rows[0].costs[project.id];
  const now=(await db.query<{d:string}>(`select to_char(now() at time zone 'Asia/Seoul','YYYY-MM-DD') as d`)).rows[0].d;
  for(const emp of [employee,zeroEmployee])for(const month of ['2026-09','2026-10','2026-11','2026-12']){
   const local=calculateLaborMonth({project,employee:emp,month,asOfDate:now,notices,employment:profiles[emp.id as keyof typeof profiles]});
   for(const field of ['amount','executableAmount','forecast','kind','rate'] as const)assert.equal(costs[emp.id][month][field],local[field],`${emp.id}:${month}:${field}`);
  }
  assert.equal(costs.NORMAL['2026-09'].amount,1500000,'입사월 실제 문서에서 빠진 직원 보험료만 0원');
  assert.equal(costs.NORMAL['2026-10'].amount,1800080,'2개월 실제 회사보험600160원은 절반으로 바꾸지 않음');
  assert.equal(costs.NORMAL['2026-11'].amount,1650040,'미고지월은 정상 회사보험300080원만 사용');
  assert.equal(costs.NORMAL['2026-11'].kind,'현물');
  assert.equal(costs.NORMAL['2026-11'].forecast,true);assert.equal(costs.NORMAL['2026-11'].executableAmount,null);
  assert.equal(costs.NORMAL['2026-12'].amount,3154360,'급여360만원·식대/육아각20만원 적용월에 정상 월 예측도 즉시 재계산');
  assert.equal(costs.ZERO['2026-11'].amount,3000000,'명시된 보험0원과 청년의무100%가 합계에 반영됨');
  await db.exec("reset role;select set_config('test.role','admin',false);");
  assert.equal(await snapshot(),before,'예측 조회는 저장된 원본과 감사 기록을 재작성하지 않음');
  const beforeReplacement=JSON.stringify((await db.query("select jsonb_agg(t order by id) as notices from hr_insurance_documents t where month in ('2026-09','2026-10')")).rows);
  for(let i=0;i<raw.length;i++){
   const entries=[{employeeId:employee.id,employeeName:employee.name,sourceRow:'row-1',source:raw[i]},
    {employeeId:zeroEmployee.id,employeeName:zeroEmployee.name,sourceRow:'row-2',source:zeroSources[i]}];
   await db.query('select binder_save_insurance($1,$2,$3,$4,$5)',['2026-11',raw[i].type,'e'.repeat(64),JSON.stringify(entries),0]);
  }
  const replaced=(await db.query<{costs:LaborMatrix}>('select binder_hr_labor_amounts($1) as costs',[stamp])).rows[0].costs[project.id];
  assert.equal(replaced.NORMAL['2026-11'].amount,1800080,'새 실제 고지가 해당 월 예측을 대체함');
  assert.equal(replaced.NORMAL['2026-12'].amount,costs.NORMAL['2026-12'].amount,'다음 월에는 새 고지의2개월분을 다시 복사하지 않음');
  assert.equal(JSON.stringify((await db.query("select jsonb_agg(t order by id) as notices from hr_insurance_documents t where month in ('2026-09','2026-10')")).rows),beforeReplacement);
 }finally{await db.close();}
});
