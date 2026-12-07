import assert from 'node:assert/strict';
import {test} from 'node:test';
import {parseInsuranceLayout,type PdfLayoutPage,type PdfText} from '../app/hr/pdf-layout.ts';
import {buildRedactionPlan} from '../app/hr/evidence.ts';
import {calculateLaborMonth} from '../app/hr/labor-engine.ts';
import {calculatePayroll} from '../app/hr/payroll.ts';
import type {InsuranceNotice,NoticeAmounts} from '../app/hr/insurance.ts';
import {healthLayoutDraft,confirmFlexibleInsurance} from '../app/hr/pdf-flexible.ts';

// Only invented values. Model rowspan cells clipped at a print page boundary.
const text=(value:string,x:number,y:number,width=40):PdfText=>({text:value,x,y,width,height:10});
function page(rows:{name?:string;kind:string;amount:number;top:number;bottom:number;open?:boolean}[],number:number):PdfLayoutPage{
 const bottom=rows.at(-1)!.bottom;
 const tokens=[text('개인별건강보험고지산출내역',15,45,210),text('202611',15,75,50),
  text('성명',45,125),text('구분',135,125),text('고지보험료',225,125,70),text(`${number}/3`,540,778)];
 const lines=[...[30,120,210,310].map(x=>({x1:x,x2:x,y1:115,y2:bottom})),
  {x1:30,x2:310,y1:115,y2:115},{x1:30,x2:310,y1:155,y2:155}];
 for(const row of rows){
  if(row.name)tokens.push(text(row.name,45,row.top+12,65));
  // Vertical printed labels and wrapped names are common in the original form.
  [...row.kind].forEach((letter,i)=>tokens.push(text(letter,135,row.top+8+i*12,12)));
  tokens.push(text(String(row.amount),235,row.top+16,55));
  lines.push({x1:row.open?120:30,x2:310,y1:row.bottom,y2:row.bottom});
 }
 return {width:600,height:800,text:tokens,lines,hasNonTextPaint:true};
}
function fixture(){return [
 page([{name:'예시가',kind:'건강',amount:42100,top:155,bottom:725,open:true}],1),
 page([{kind:'요양',amount:5400,top:155,bottom:225},{name:'예시나',kind:'건강',amount:73300,top:225,bottom:725,open:true}],2),
 page([{kind:'요양',amount:9100,top:155,bottom:225}],3),
];}

test('페이지 끝의 열린 건강 행과 다음 쪽 첫 요양 행을 둘 다 보존한다',()=>{
 for(const skip of [false,true]){
  const pages=fixture(),parsed=parseInsuranceLayout(pages,'health',skip);
  assert.deepEqual(parsed.people.map(p=>p.name),['예시가','예시나']);
  assert.deepEqual(parsed.people.map(p=>p.source),[{type:'health',healthBilledTotal:42100,careBilledTotal:5400},{type:'health',healthBilledTotal:73300,careBilledTotal:9100}]);
  assert.deepEqual(parsed.people.map(p=>p.fragments.map(f=>f.page)),[[0,1],[1,2]]);
  assert.equal(parsed.skippedRows,undefined);assert.equal(parsed.redactionVerified,undefined);
  const rows=parsed.people.flatMap(p=>p.fragments.map(f=>({...f,employeeId:p.key})));
  const plan=buildRedactionPlan(pages,rows,[parsed.people[0].key]);
  assert.deepEqual(plan.map(p=>p.remove),[false,false,true]);
  assert.ok(plan[1].masks.length>0,'다른 직원의 건강 행은 같은 페이지에서도 마스킹');
 }
});

test('표 제목 아래 빈 구간과 연속된 세그먼트 테두리는 페이지 연결을 끊지 않는다',()=>{
 const pages=fixture();
 pages[1].lines.push({x1:30,x2:310,y1:145,y2:145});
 pages[0].lines=pages[0].lines.flatMap(line=>line.x1===line.x2?[{...line,y2:155},{...line,y1:155}]:[line]);
 const parsed=parseInsuranceLayout(pages,'health',true);
 assert.equal(parsed.people.length,2);assert.equal(parsed.skippedRows,undefined);
});

test('잘린 행은 반대 구분·누락된 요양 금액을 추측해 합치지 않는다',()=>{
 for(const mutate of [(pages:PdfLayoutPage[])=>{pages[1].text=pages[1].text.map(t=>t.text==='요'?{...t,text:'건'}:t.text==='양'?{...t,text:'강'}:t);},
  (pages:PdfLayoutPage[])=>{pages[1].text=pages[1].text.filter(t=>t.text!=='5400');}]){
  const pages=fixture();mutate(pages);
  assert.throws(()=>parseInsuranceLayout(pages,'health'));
  const tolerant=parseInsuranceLayout(pages,'health',true);
  assert.ok(!tolerant.people.some(p=>p.name==='예시가'));
  assert.ok((tolerant.skippedRows||0)>0);
 }
});

test('확인된 빈 장만 무시하며 원본 페이지 번호와 건강·요양 쌍은 보존한다',()=>{
 const pages=fixture();pages.splice(1,0,{width:600,height:800,text:[],lines:[],hasNonTextPaint:false});
 const parsed=parseInsuranceLayout(pages,'health',true,{reviewIncompleteHealth:true});assert.equal(parsed.people.length,2);assert.equal(parsed.pendingHealthRows,undefined);assert.equal(parsed.skippedRows,undefined);
 assert.deepEqual(parsed.people[0].fragments.map(f=>f.page),[0,2]);assert.equal(parsed.healthPairDiagnostics?.ignoredBlankPages,1);
});

test('같은 페이지에서 구분이 확인된 건강·요양 두 행도 한 직원으로 묶는다',()=>{
 const parsed=parseInsuranceLayout([page([{name:'예시가',kind:'건강',amount:42100,top:155,bottom:225},{kind:'요양',amount:0,top:225,bottom:295}],1)],'health',true);
 assert.equal(parsed.people.length,1);assert.deepEqual(parsed.people[0].source,{type:'health',healthBilledTotal:42100,careBilledTotal:0});
 assert.equal(parsed.skippedRows,undefined);assert.equal(parsed.people[0].fragments.length,2);
});

test('이름 없는 첫 요양 행을 앞선 완성 직원이나 다른 이름의 건강 행에 넘기지 않는다',()=>{
 const complete=page([{name:'예시가',kind:'건강',amount:42100,top:155,bottom:225},{kind:'요양',amount:5400,top:225,bottom:295}],1);
 const extra=page([{kind:'요양',amount:9000,top:155,bottom:225},{name:'예시나',kind:'건강',amount:73300,top:225,bottom:725,open:true}],2);
 const parsed=parseInsuranceLayout([complete,extra,fixture()[2]],'health',true);
 assert.equal(parsed.people.length,2);assert.equal(parsed.skippedRows,1);
 assert.deepEqual(parsed.people[0].source,{type:'health',healthBilledTotal:42100,careBilledTotal:5400});
 assert.deepEqual(parsed.people[1].source,{type:'health',healthBilledTotal:73300,careBilledTotal:9100});
});

test('건강·요양 페이지 연결 후 급여와 실제보험 인건비가 모두 계산된다',()=>{
 const parsed=parseInsuranceLayout(fixture(),'health',true);
 const employee={id:'qa-1',name:'예시가',joined:'2025-01',left:null,salaries:{'2026-11':3000},insuranceExemptions:[]};
 const sources:NoticeAmounts[]=[{type:'pension',employee:100000,employer:100000},{type:'employment',employeeUnemployment:10000,employerUnemployment:10000,employerSupport:3000},{type:'accident',billedEmployerTotal:12000,wageClaimIncluded:1000}];
 const notices:InsuranceNotice[]=[parsed.people[0].source,...sources].map(source=>({id:source.type,version:1,month:'2026-11',type:source.type,uploadedAt:'2026-11-25T00:00:00Z',sourceHash:'a'.repeat(64),entries:[{employeeId:employee.id,employeeName:employee.name,source}]}));
 const project={id:'qa-project',start:'2026-01',end:'2026-12',status:'참여중',multiplier:false,laborMethod:'actual-insurance' as const,phases:[{id:'qa-phase',start:'2026-01',end:'2026-12'}],allocations:[{employeeId:employee.id,kind:'현금' as const,rates:{'2026-11':20}}]};
 const labor=calculateLaborMonth({project,employee,month:'2026-11',asOfDate:'2026-11-25',notices});
 const payroll=calculatePayroll(employee,'2026-11',notices,undefined);
 assert.equal(labor.employerInsurance,172500);assert.ok(labor.amount!>0);assert.deepEqual(labor.issues,[]);
 assert.equal(payroll.employerInsurance,172500);assert.deepEqual(payroll.missingTypes,[]);
});

test('인쇄가 다음쪽에 이름을 반복해도 건강과 요양을 연결하고 다른 이름이면 합치지 않는다',()=>{
 const pages=fixture();pages[1].text.push(text('예시가',45,167,65));pages[2].text.push(text('예시나',45,167,65));
 // Invented matching identifiers remain parse-local; they must never appear in parsed output.
 for(const [index,p] of pages.entries()){
  p.lines.push(...[430,580].map(x=>({x1:x,x2:x,y1:115,y2:index<2?725:225})));
  p.text.push(text('증번호',335,125,40),text('주민번호',450,125,60));
  for(const top of index===1?[155,225]:[155]){
   const id=index===0||index===1&&top===155?'01111111111':'02222222222';
   p.text.push(text(id,325,top+12,90),text('000101-1******',440,top+12,120));
  }
 }
 const parsed=parseInsuranceLayout(pages,'health',true,{reviewIncompleteHealth:true});
 assert.equal(parsed.people.length,2);assert.equal(parsed.pendingHealthRows,undefined);assert.equal(parsed.skippedRows,undefined);
 assert.deepEqual(parsed.people[0].source,{type:'health',healthBilledTotal:42100,careBilledTotal:5400});
 pages[1].text=pages[1].text.map(t=>t.text==='예시가'?{...t,text:'다른직원'}:t);
 const ambiguous=parseInsuranceLayout(pages,'health',true,{reviewIncompleteHealth:true});assert.ok(ambiguous.pendingHealthRows?.length);
 const noIds=fixture();noIds[1].text.push(text('예시가',45,167,65));
 assert.ok(parseInsuranceLayout(noIds,'health',true,{reviewIncompleteHealth:true}).pendingHealthRows?.length,'이름만 같은 분리 행은 임의 연결하지 않음');
});

test('건강만 읽힌 행은 빈칸으로 숨기지 않고 확인창으로 넘기며 실제0원 확인도 보존한다',()=>{
 const pages=[fixture()[0]],parsed=parseInsuranceLayout(pages,'health',true,{reviewIncompleteHealth:true});
 assert.equal(parsed.people.length,0);assert.equal(parsed.pendingHealthRows?.[0].name,'예시가');
 const draft=healthLayoutDraft(parsed);assert.equal(draft.rows[0].fields.healthBilledTotal?.value,'42100');assert.equal(draft.rows[0].fields.careBilledTotal?.uncertain,true);
 const corrected=confirmFlexibleInsurance(draft,{'row-1':{careBilledTotal:'0'}});assert.deepEqual(corrected.people[0].source,{type:'health',healthBilledTotal:42100,careBilledTotal:0});assert.equal(corrected.skippedRows,0);
 assert.equal(corrected.redactionVerified,false,'판독 경계가 완전히 확인되지 않은 원본은 증빙으로 내보내지 않음');
 const skipped=confirmFlexibleInsurance(draft,{'row-1':{careBilledTotal:''}});assert.equal(skipped.people.length,0);assert.equal(skipped.skippedRows,1);
});
