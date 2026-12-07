import test from 'node:test';import assert from 'node:assert/strict';
import {planInsuranceReimport} from '../app/hr/insurance-reimport.ts';
import {matchSavedOriginal} from '../app/hr/original-match.ts';
import {insuranceNameMapping} from '../app/hr/name-links.ts';
import {calculatePayroll} from '../app/hr/payroll.ts';
import {calculateLaborMonth} from '../app/hr/labor-engine.ts';
import {resolveEmployeeInsurance,type InsuranceNotice} from '../app/hr/insurance.ts';
import type {LocalOriginal} from '../app/hr/pdf-browser.ts';
const people=['검토가람','검토나래','검토다온'].map((name,i)=>({id:'qa-person-'+i,name,joined:'2025-01',left:null,salaries:{'2026-11':3000},insuranceExemptions:[]}));
const source={type:'health' as const,healthBilledTotal:42000,careBilledTotal:5000};
const notice=(indices:number[],version=1):InsuranceNotice=>({id:'qa-notice-'+version,version,month:'2026-11',type:'health',uploadedAt:'2026-11-25T00:00:00Z',sourceHash:'a'.repeat(64),entries:indices.map((i,n)=>({employeeId:people[i].id,employeeName:people[i].name,sourceRow:'row-'+(n+1),source:{...source}}))});

test('같은 파일 재등록: 일부 누락된 저장본에 완성 행 두 개를 복구하고 공란은 기존 값 삭제 없이 건너뛴다',()=>{
 const old=notice([2]),next=notice([0,1,2],2),before=structuredClone(old);
 const plan=planInsuranceReimport(old,next,1);assert.equal(plan.action,'review');assert.equal(plan.changes.filter(c=>c.kind==='added').length,2);assert.deepEqual(old,before);
 const mapping=insuranceNameMapping(next.entries.map((e,i)=>({key:'row-'+(i+1),name:e.employeeName})),people,[]);
 assert.deepEqual(Object.values(mapping),people.map(p=>p.id));
 for(const employee of people.slice(0,2)){
  assert.equal(resolveEmployeeInsurance([old],employee,'2026-11','health').status,'missing');
  const restored=resolveEmployeeInsurance([next],employee,'2026-11','health');assert.equal(restored.status,'actual');assert.equal(restored.amounts.employerHealth,42000);
  const others:InsuranceNotice[]=[{type:'pension' as const,employee:100000,employer:100000},{type:'employment' as const,employeeUnemployment:10000,employerUnemployment:10000,employerSupport:3000},{type:'accident' as const,billedEmployerTotal:12000,wageClaimIncluded:0}].map(s=>({...next,id:s.type,type:s.type,entries:[{employeeId:employee.id,employeeName:employee.name,source:s}]}));
  const project={id:'qa-project',start:'2026-11',end:'2026-11',status:'참여중',multiplier:false,laborMethod:'actual-insurance' as const,phases:[{id:'qa-phase',start:'2026-11',end:'2026-11'}],allocations:[{employeeId:employee.id,kind:'현금' as const,rates:{'2026-11':20}}]};
  const payroll=calculatePayroll(employee,'2026-11',[next,...others],undefined),labor=calculateLaborMonth({employee,project,month:'2026-11',asOfDate:'2026-11-25',notices:[next,...others]});
  assert.deepEqual(payroll.missingTypes,[]);assert.equal(payroll.employerInsurance,172000);assert.equal(labor.employerInsurance,172000);assert.ok(labor.amount!>0);assert.deepEqual(labor.issues,[]);
 }
});

test('같은 해시라도 직원 행이 늘면 원본 연결만 하고 저장을 생략하지 않는다',()=>{
 assert.equal(planInsuranceReimport(notice([2]),notice([0,1,2],2)).action,'review');
 assert.equal(planInsuranceReimport(notice([0,1,2]),notice([0,1,2],2)).action,'link');
 const changedRows=notice([0,1,2],2);changedRows.entries[0].sourceRow='row-9';
 assert.equal(planInsuranceReimport(notice([0,1,2]),changedRows).action,'save');
});

test('빈칸으로 빠진 기존 직원은 보존하며 읽힌 값이 같으면 새 버전을 만들지 않는다',()=>{
 assert.equal(planInsuranceReimport(notice([0,1,2]),notice([0,1],2),1).action,'unchanged-partial');
 assert.equal(planInsuranceReimport(notice([0,1,2]),notice([0,1],2),0).action,'review');
 assert.equal(planInsuranceReimport(null,notice([0,1]),1).action,'save');
});

test('빈칸이 있어도 완성된 수정·신규행은 반영하고 빠진 기존 직원 금액과 식별자는 보존한다',()=>{
 const old=notice([0,1]),next=notice([0,2],2),before=structuredClone(old);next.entries[0].source={...source,healthBilledTotal:51000};
 const plan=planInsuranceReimport(old,next,1);assert.equal(plan.action,'merge');
 assert.equal(plan.retainedEmployees,1);assert.equal(plan.changes.filter(c=>c.kind==='changed').length,1);assert.equal(plan.changes.filter(c=>c.kind==='added').length,1);
 assert.deepEqual(plan.merged.entries.map(e=>e.employeeId),[people[0].id,people[2].id,people[1].id]);
 assert.deepEqual(plan.merged.entries.find(e=>e.employeeId===people[1].id)?.source,old.entries[1].source);
 assert.deepEqual(old,before);assert.equal(new Set(plan.merged.entries.map(e=>e.sourceRow)).size,3);
});

test('서로 다른 월·보험 또는 중복 직원은 재등록 계획을 만들 수 없다',()=>{
 assert.throws(()=>planInsuranceReimport(notice([0]),{...notice([0],2),month:'2026-10'}));
 const duplicate=notice([0,0],2);assert.throws(()=>planInsuranceReimport(notice([0]),duplicate));
});

test('같은 파일·행 번호·금액이어도 이름과 직원 연결이 다르면 다른 사람에게 붙이지 않는다',()=>{
 const old=notice([0]);
 const original={hash:old.sourceHash,bytes:new Uint8Array(),mapping:{'row-1':people[1].id},parsed:{type:'health',month:old.month,pages:[],people:[{key:'row-1',name:people[1].name,source,fragments:[]}]}} as LocalOriginal;
 const before=structuredClone(original.mapping);assert.throws(()=>matchSavedOriginal(original,old));assert.deepEqual(original.mapping,before);
});
