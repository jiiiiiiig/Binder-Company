import assert from "node:assert/strict";
import { test } from "node:test";
import { buildRedactionPlan, canManageHr, evidenceReadiness } from "../app/hr/evidence.ts";
import type {InsuranceNotice,NoticeAmounts} from '../app/hr/insurance.ts';

test("관리자/편집자만 HR 가능, 조회자는 직접 다운로드 요청도 거부", () => {
  assert.equal(canManageHr("admin"), true); assert.equal(canManageHr("editor"), true);
  assert.equal(canManageHr("viewer"), false); assert.equal(canManageHr(null), false);
});

test('대표자는 고용·산재 행이 없어도 증빙을 만들고, 실제 누락 직원은 이름으로 표시',()=>{
 const sources:NoticeAmounts[]=[{type:'health',healthBilledTotal:0,careBilledTotal:0},{type:'pension',employee:0,employer:0},{type:'employment',employeeUnemployment:0,employerUnemployment:0,employerSupport:0},{type:'accident',billedEmployerTotal:0,wageClaimIncluded:0}];
 const notices:InsuranceNotice[]=sources.map(source=>({id:source.type,type:source.type,month:'2026-09',version:1,uploadedAt:'2026-09-21',sourceHash:'a'.repeat(64),entries:source.type==='health'||source.type==='pension'?[{employeeId:'2',employeeName:'SYNTHETIC_PERSON_1',source}]:[]}));
 const project={id:'P',status:'참여중',start:'2026-01',end:'2026-12',multiplier:false,phases:[{start:'2026-01',end:'2026-12'}],allocations:[{employeeId:'2',kind:'현금' as const,youthNew:true,rates:{}}]};
 const employee={id:'2',name:'SYNTHETIC_PERSON_1',insuranceExemptions:['employment','accident'],joined:'2020-01',left:null,salaries:{}};
 assert.equal(evidenceReadiness({role:'admin',project,employees:[employee],month:'2026-09',notices,selectedHashes:['a'.repeat(64)]}).allowed,true);
 const missing=evidenceReadiness({role:'admin',project:{...project,allocations:[{...project.allocations[0],employeeId:'9'}]},employees:[{...employee,id:'9',name:'가상직원'}],month:'2026-09',notices,selectedHashes:['a'.repeat(64)]});
 assert.ok(missing.issues.every(text=>text.startsWith('가상직원:')));assert.ok(missing.issues.every(text=>!text.includes('참여인력 9')));
 const redacted=buildRedactionPlan([{width:600,height:800}],[{employeeId:'other',page:0,top:100,bottom:140}],[],true);
 assert.equal(redacted[0].remove,false);assert.deepEqual(redacted[0].masks,[{x:0,y:100,width:600,height:40}]);
});

test('입사월의 등록된 고지서에 직원이 없으면 0원 증빙을 허용하되 미등록·이후 누락은 차단',()=>{
 const sources:NoticeAmounts[]=[{type:'health',healthBilledTotal:200000,careBilledTotal:20000},{type:'pension',employee:135000,employer:135000},{type:'employment',employeeUnemployment:9000,employerUnemployment:9000,employerSupport:3000},{type:'accident',billedEmployerTotal:10000,wageClaimIncluded:1000}];
 const notices:InsuranceNotice[]=sources.map(source=>({id:source.type,type:source.type,month:'2026-09',version:1,uploadedAt:'2026-09-21',sourceHash:'a'.repeat(64),entries:[{employeeId:'OTHER',employeeName:'가상기존직원',source}]}));
 const employee={id:'NEW',name:'가상신규직원',joined:'2026-09',left:null,salaries:{}};
 const project={id:'P',status:'참여중',start:'2026-01',end:'2026-12',multiplier:false,phases:[{start:'2026-01',end:'2026-12'}],allocations:[{employeeId:employee.id,kind:'현금' as const,youthNew:true,rates:{}}]};
 const input={role:'admin' as const,project,employees:[employee],month:'2026-09',notices,selectedHashes:['a'.repeat(64)]};
 const unbilled=evidenceReadiness(input);assert.equal(unbilled.allowed,true);assert.deepEqual(unbilled.issues,[]);assert.deepEqual(unbilled.participants,['NEW']);
 assert.equal(evidenceReadiness({...input,notices:notices.filter(n=>n.type!=='health')}).allowed,false,'고지서 자체 미등록은 0원 아님');
 assert.equal(evidenceReadiness({...input,selectedHashes:[]}).allowed,false,'0원이더라도 원본 PDF 연결은 필요');
 assert.equal(evidenceReadiness({...input,employees:[{...employee,joined:'2026-08'}]}).allowed,false,'입사월 이후 직원 누락은 0원 아님');
 const next=notices.map(n=>({...n,month:'2026-10'}));
 assert.equal(evidenceReadiness({...input,month:'2026-10',notices:next}).allowed,false,'다음 달 실제 고지서에 직원이 없으면 누락');
 const registered=next.map(n=>({...n,entries:n.entries.map(e=>({...e,employeeId:employee.id,employeeName:employee.name}))}));
 assert.equal(evidenceReadiness({...input,month:'2026-10',notices:registered}).allowed,true,'다음 달 직원 행이 등록되면 정상 증빙');
 const hidden=buildRedactionPlan([{width:600,height:800}],[{employeeId:'OTHER',page:0,top:100,bottom:140}],[],true);
 assert.deepEqual(hidden[0],{page:0,remove:false,masks:[{x:0,y:100,width:600,height:40}]},'보험료가 고지되지 않은 신규 직원의 가짜 행을 만들지 않고 다른 직원은 모두 가림');
});
test("직원 행 전체 마스킹·페이지 걸친 행 처리·미참여 전용페이지 제거", () => {
  const plan = buildRedactionPlan([{ width: 600, height: 800 }, { width: 600, height: 800 }, { width: 600, height: 800 }], [
    { employeeId: "A", page: 0, top: 200, bottom: 240 },
    { employeeId: "B", page: 0, top: 240, bottom: 280 },
    { employeeId: "A", page: 1, top: 100, bottom: 140 },
    { employeeId: "C", page: 1, top: 140, bottom: 180 },
    { employeeId: "C", page: 2, top: 100, bottom: 140 },
  ], ["A"]);
  assert.deepEqual(plan[0].masks, [{ x: 0, y: 240, width: 600, height: 40 }]);
  assert.equal(plan[1].remove, false); assert.equal(plan[2].remove, true);
  assert.throws(() => buildRedactionPlan([{ width: 600, height: 800 }], [{ employeeId: "A", page: 0, top: 200, bottom: 900 }], ["A"]));
  assert.throws(() => buildRedactionPlan([{ width: 600, height: 800 }], [{ employeeId: "A", page: 0, top: 200, bottom: 240 }], ["B"]));
});
test("고지4개가 없으면 예측값이 있어도 증빙은 차단", () => {
  const result = evidenceReadiness({ role: "admin", project: { id: "P", status: "참여중", start: "2026-01", end: "2026-12", multiplier: false,
    phases: [{ start: "2026-01", end: "2026-12" }], allocations: [{ employeeId: "A", kind: "현금", youthNew: true, rates: {} }] },
    employees: [{ id: "A", joined: "2026-01", left: null, salaries: {} }], month: "2026-09", notices: [], selectedHashes: [] });
  assert.equal(result.allowed, false); assert.equal(result.issues.length, 4); assert.deepEqual(result.participants, ["A"]);
});
