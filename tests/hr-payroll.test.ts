import assert from 'node:assert/strict';
import {test} from 'node:test';
import {calculateWithholding,calculatePayroll,payrollSettingsForMonth,validateProfile} from '../app/hr/payroll.ts';
import type {InsuranceNotice,NoticeAmounts} from '../app/hr/insurance.ts';
import tables from '../app/hr/tax-tables.json' with {type:'json'};

test('공식 간이세액표 646구간 연결·가족11명·천만원 기준',()=>{
 const t=tables['2026-03'];assert.equal(t.bands.length,646);
 for(let i=1;i<t.bands.length;i++)assert.equal(t.bands[i-1][1],t.bands[i][0]);
 for(const row of t.bands)for(let f=1;f<=11;f++){
  assert.equal(calculateWithholding(row[0]*1000,f,0,'2026-09').incomeTax,row[f+1]);
  assert.equal(calculateWithholding(row[1]*1000-1,f,0,'2026-09').incomeTax,row[f+1]);
 }
 assert.equal(calculateWithholding(10_000_000,1,0,'2026-09').incomeTax,1507400);
 assert.equal(calculateWithholding(14_000_000,1,0,'2026-09').incomeTax,2904400);
 assert.equal(calculateWithholding(28_000_000,1,0,'2026-09').incomeTax,8118000);
});

test('대표자 고용·산재는 미입력이 아니라0원, 실지급액은 기본급-개인보험-세금',()=>{
 const employee={id:'2',name:'SYNTHETIC_PERSON_1',insuranceExemptions:['employment','accident'],joined:'2020-01',left:null,salaries:{'2026-09':5000}};
 const sources:NoticeAmounts[]=[{type:'health',healthBilledTotal:200000,careBilledTotal:20000},{type:'pension',employee:135000,employer:135000}];
 const notices:InsuranceNotice[]=sources.map(source=>({id:source.type,type:source.type,month:'2026-09',version:1,sourceHash:'a'.repeat(64),uploadedAt:'2026-09-21',entries:[{employeeId:'2',employeeName:'SYNTHETIC_PERSON_1',source}]}));
 const snapshot=structuredClone(notices),r=calculatePayroll(employee,'2026-09',notices,undefined);
 assert.equal(r.status,'ready');assert.equal(r.employeeInsurance,355000);assert.equal(r.employerInsurance,355000);
 assert.equal(r.contributions?.employeeEmployment,0);assert.equal(r.contributions?.employerAccident,0);
 assert.equal(r.net,r.gross!-r.employeeInsurance!-r.incomeTax!-r.localTax!);assert.deepEqual(r.issues,[]);assert.deepEqual(notices,snapshot);
 const other=calculatePayroll({...employee,insuranceExemptions:[],id:'9',name:'가상직원'},'2026-09',notices,undefined);
 assert.equal(other.net,null);assert.deepEqual(other.issues,['보험 내역 업로드 필요(건강,연금)']);
 assert.equal(other.incomeTax,r.incomeTax,'보험자료 유무는 소득세 계산을 막지 않는다');
});
test('2026년3월 개정 자녀공제·100%·지방세·부양가족 경계',()=>{
 const old=calculateWithholding(5_000_000,2,1,'2026-02'),now=calculateWithholding(5_000_000,2,1,'2026-03');
 assert.equal(old.incomeTax-now.incomeTax,8330);
 assert.equal(now.localTax,Math.floor(now.incomeTax/100)*10);
 assert.throws(()=>calculateWithholding(3_000_000,1,1,'2026-09'));
 assert.throws(()=>calculateWithholding(-1,1,0,'2026-09'));
 assert.equal(calculateWithholding(769999,1,0,'2026-09').incomeTax,0);
});
test('급여대장 누락은0원으로 감추지 않으며 비과세 설정은 적용월부터',()=>{
 const employee={id:'A',joined:'2026-01',left:null,salaries:{'2026-09':5000}};
 const profile={employeeId:'A',version:0,effective:{'2026-10':{mealExempt:200000,childcareExempt:0,dependents:1,eligibleChildren:0}}};
 assert.equal(calculatePayroll(employee,'2026-09',[],profile).net,null);
 assert.deepEqual(calculatePayroll(employee,'2026-09',[],profile).issues,['보험 내역 업로드 필요(건강,연금)']);
 assert.equal(calculatePayroll(employee,'2026-09',[],profile).incomeTax,calculateWithholding(4800000,1,0,'2026-09').incomeTax,'보험 누락이어도 소득세는 자동 계산');
 assert.throws(()=>validateProfile({...profile,effective:{'2026-09':{mealExempt:-1,childcareExempt:0,dependents:1,eligibleChildren:0}}}));
});

test('식대20만원·육아0 기본값은 수정 가능하며 저장된0·적용월·이후값을 보존',()=>{
 const defaults={mealExempt:200000,childcareExempt:0,dependents:1,eligibleChildren:0};
 assert.deepEqual(payrollSettingsForMonth(undefined,'2026-09'),defaults);
 assert.deepEqual(payrollSettingsForMonth({employeeId:'A',version:0,effective:{}},'2026-09'),defaults);
 const zero={mealExempt:0,childcareExempt:120000,dependents:2,eligibleChildren:1};
 const changed={mealExempt:150000,childcareExempt:0,dependents:1,eligibleChildren:0};
 const profile={employeeId:'A',version:2,effective:{'2026-09':zero,'2026-12':changed}},snapshot=structuredClone(profile);
 assert.deepEqual(payrollSettingsForMonth(profile,'2026-08'),defaults);
 assert.deepEqual(payrollSettingsForMonth(profile,'2026-09'),zero);
 assert.deepEqual(payrollSettingsForMonth(profile,'2026-11'),zero);
 assert.deepEqual(payrollSettingsForMonth(profile,'2026-12'),changed);
 assert.deepEqual(payrollSettingsForMonth(profile,'2027-01'),changed);
 const draft=payrollSettingsForMonth(profile,'2026-09');draft.mealExempt=200000;
 assert.deepEqual(profile,snapshot);
 const defaultDraft=payrollSettingsForMonth(undefined,'2026-09');defaultDraft.mealExempt=0;
 assert.deepEqual(payrollSettingsForMonth(undefined,'2026-09'),defaults);
 assert.throws(()=>payrollSettingsForMonth(profile,'2026-13'));
});

test('개인 설정이 없어도 기본값으로 세금을 자동 계산하며 개별 저장값은 유지',()=>{
 const employee={id:'A',joined:'2026-01',left:null,salaries:{'2026-09':5000}};
 const sources:NoticeAmounts[]=[{type:'health',healthBilledTotal:0,careBilledTotal:0},{type:'pension',employee:0,employer:0},{type:'employment',employeeUnemployment:0,employerUnemployment:0,employerSupport:0},{type:'accident',billedEmployerTotal:0,wageClaimIncluded:0}];
 const notices:InsuranceNotice[]=sources.map(source=>({id:source.type,type:source.type,month:'2026-09',version:1,sourceHash:'a'.repeat(64),uploadedAt:'2026-09-21',entries:[{employeeId:'A',employeeName:'가상직원',source}]}));
 const missing=calculatePayroll(employee,'2026-09',notices,undefined);
 assert.equal(missing.status,'ready');assert.equal(missing.net,4661840);assert.deepEqual(missing.issues,[]);
 const profile={employeeId:'A',version:1,effective:{'2026-09':payrollSettingsForMonth(undefined,'2026-09')}};
 const normal=calculatePayroll(employee,'2026-09',notices,profile);
 assert.equal(normal.status,'ready');assert.equal('taxable'in normal?normal.taxable:null,4800000);
 assert.equal(normal.net,missing.net);assert.equal(normal.employeeInsurance,0);assert.equal(normal.employerInsurance,0);
 const edited=calculatePayroll(employee,'2026-09',notices,{...profile,effective:{'2026-09':{...profile.effective['2026-09'],mealExempt:0}}});
 assert.equal(edited.status,'ready');assert.equal('taxable'in edited?edited.taxable:null,5000000);
 assert.notEqual(edited.net,normal.net);
});

test('급여대장: 입사월 누락과 고용·산재 미고지는 보험별0원으로 계산하고 다음달 실고지에 반영',()=>{
 const employee={id:'new',joined:'2026-09',left:null,salaries:{'2026-09':3000,'2026-10':3000}};
 const sources:NoticeAmounts[]=[{type:'health',healthBilledTotal:200000,careBilledTotal:20000},{type:'pension',employee:135000,employer:135000},{type:'employment',employeeUnemployment:9000,employerUnemployment:9000,employerSupport:3000},{type:'accident',billedEmployerTotal:10000,wageClaimIncluded:1000}];
 const posted:InsuranceNotice[]=sources.map(source=>({id:source.type,type:source.type,month:'2026-09',version:1,sourceHash:'a'.repeat(64),uploadedAt:'2026-09-21',entries:[{employeeId:'existing',employeeName:'기존직원',source}]}));
 const first=calculatePayroll(employee,'2026-09',posted,undefined);
 assert.equal(first.status,'ready');assert.equal(first.employeeInsurance,0);assert.equal(first.employerInsurance,0);assert.deepEqual(first.issues,[]);
 assert.equal(first.net,first.gross!-first.incomeTax!-first.localTax!);
 const noHealth=calculatePayroll(employee,'2026-09',posted.filter(doc=>doc.type!=='health'),undefined);
 assert.equal(noHealth.net,null);assert.deepEqual(noHealth.issues,['보험 내역 업로드 필요(건강)']);
 const after=calculatePayroll({...employee,joined:'2026-08'},'2026-09',posted,undefined);
 assert.equal(after.net,null);assert.deepEqual(after.issues,['보험 내역 업로드 필요(건강,연금)']);
 const nextDocs=posted.map(doc=>({...doc,id:`next-${doc.id}`,month:'2026-10',entries:doc.entries.map(entry=>({...entry,employeeId:'new',source:Object.fromEntries(Object.entries(entry.source).map(([key,value])=>[key,key==='type'?value:(value as number)*2])) as NoticeAmounts}))}));
 const next=calculatePayroll(employee,'2026-10',[...posted,...nextDocs],undefined);
 assert.equal(next.status,'ready');assert.equal(next.employeeInsurance,728000);assert.equal(next.employerInsurance,754000);
});
