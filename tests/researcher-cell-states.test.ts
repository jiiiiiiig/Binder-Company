import test from 'node:test';
import assert from 'node:assert/strict';
import {researcherData,type ResearcherCell} from '../app/hr/researcher-data.ts';
import {calculateLaborMonth,aggregateLabor} from '../app/hr/labor-engine.ts';
import {calculatePayroll} from '../app/hr/payroll.ts';
import type {InsuranceNotice,NoticeAmounts} from '../app/hr/insurance.ts';

type Input=Parameters<typeof researcherData>[0];
const source:NoticeAmounts[]=[
 {type:'health',healthBilledTotal:200000,careBilledTotal:20000},
 {type:'pension',employee:135000,employer:135000},
 {type:'employment',employeeUnemployment:9000,employerUnemployment:9000,employerSupport:3000},
 {type:'accident',billedEmployerTotal:10000,wageClaimIncluded:1000},
];
function notices(months:string[],employeeId='worker',amounts=source):InsuranceNotice[]{
 return months.flatMap(month=>amounts.map(item=>({id:`${month}-${item.type}`,type:item.type,month,version:1,uploadedAt:`${month}-21`,sourceHash:'a'.repeat(64),entries:[{employeeId,employeeName:'검증직원',source:structuredClone(item)}]})));
}
function fixture(months=['2026-09','2026-10']):Input{
 const employee={id:'worker',name:'검증직원',joined:'2024-01',left:null,salaries:Object.fromEntries(months.map(month=>[month,3000]))};
 const phase={id:'one',start:months[0],end:months.at(-1)!,label:'1차년도'};
 return {project:{id:'P',alias:'검증과제',status:'참여중',start:phase.start,end:phase.end,multiplier:false,laborMethod:'actual-insurance',phases:[phase],allocations:[{employeeId:employee.id,kind:'현금',rates:Object.fromEntries(months.map(month=>[month,20]))}]},phase,employees:[employee],profiles:[{employeeId:employee.id,version:1,hireDate:'2024-01-01',effective:{'2026-01':{mealExempt:200000,childcareExempt:0,dependents:1,eligibleChildren:0}}}],notices:notices(months),asOfDate:'2026-10-29',final:false};
}
const number=(cell:ResearcherCell)=>typeof cell.value==='number'?cell.value:cell.cached;

test('참여 설정 0%는 직원과 월 정보를 포함하며 지급액만 안전한 숫자 0으로 작성',()=>{
 const input=fixture();
 input.project.allocations[0]={...input.project.allocations[0],kind:'MIX',rates:{'2026-09':0,'2026-10':0},monthKinds:{'2026-10':'현물'}};
 const before=JSON.stringify(input),data=researcherData(input);
 assert.equal(data.blocks.length,1,'참여율이 전부 0%여도 현금·현물 참여 설정된 직원은 포함');
 for(const [index,row] of data.blocks[0].cells.entries()){
  const payroll=calculatePayroll(input.employees[0],data.months[index],input.notices,input.profiles[0]);
  assert.equal(row[0].value,3000000);assert.equal(row[1].value,payroll.net);
  assert.equal(row[2].cached,377000);assert.equal(row[2].formula,'200000+20000+135000+12000+10000');
  assert.equal(row[3].cached,250000);assert.equal(row[3].formula,'{gross}/12','0%의 엔진 salary=0을 퇴직급여에 사용하지 않음');
  assert.equal(row[4].value,0);
  for(const cell of row.slice(5)){assert.equal(cell.value,0);assert.equal(cell.formula,undefined);}
  assert.ok(row.every(cell=>cell.state==='confirmed'));
 }
 assert.equal(JSON.stringify(input),before,'급여·참여율·보험 입력은 변경하지 않음');
 assert.doesNotThrow(()=>researcherData({...input,final:true}));
});

test('미참여 설정·제외월·입사 전·퇴사 후는 회색 빈칸이며 무관한 직원은 추가하지 않음',()=>{
 const months=['2026-01','2026-02','2026-03','2026-04','2026-05'],input=fixture(months);
 input.employees[0]={...input.employees[0],joined:'2026-02',left:'2026-05'};
 input.profiles[0]={...input.profiles[0],hireDate:'2026-02-01'};
 input.project.allocations[0].excluded={'2026-03':true};
 input.employees.push({...input.employees[0],id:'unrelated',name:'미참여직원'});
 input.employees.push({...input.employees[0],id:'unallocated',name:'무관한직원'});
 input.project.allocations.push({employeeId:'unrelated',kind:'미참여',rates:Object.fromEntries(months.map(month=>[month,100]))});
 const data=researcherData(input);
 assert.deepEqual(data.blocks.map(block=>block.employeeId),['worker']);
 for(const index of [0,2,4])for(const cell of data.blocks[0].cells[index])assert.deepEqual(cell,{state:'inactive'});
 for(const index of [1,3])assert.equal(data.blocks[0].cells[index][0].value,3000000);
 const phaseKinds=fixture();
 phaseKinds.project.phases=[{id:'off',start:'2026-09',end:'2026-09'},{id:'on',start:'2026-10',end:'2026-10'}];
 phaseKinds.project.allocations[0].phaseKinds={off:'미참여',on:'현금'};
 assert.ok(researcherData(phaseKinds).blocks[0].cells[0].every(cell=>cell.state==='inactive'&&cell.value===undefined&&cell.formula===undefined));
});

test('실제 0원은 누락이 아닌 확정 0원이며 면제와 입사월 미고지도 확정 처리',()=>{
 const zero=source.map(item=>Object.fromEntries(Object.entries(item).map(([key,value])=>[key,key==='type'?value:0])) as NoticeAmounts),input=fixture(['2026-09']);
 input.project.allocations[0].rates={'2026-09':0};input.notices=notices(['2026-09'],'worker',zero);
 let row=researcherData({...input,final:true}).blocks[0].cells[0];
 assert.equal(row[2].cached,0);assert.equal(row[2].formula,'0+0+0+0+0');assert.equal(row[2].state,'confirmed');
 const joining=fixture(['2026-09']);
 joining.employees[0]={...joining.employees[0],joined:'2026-09'};joining.profiles[0].hireDate='2026-09-01';
 joining.project.allocations[0].rates={'2026-09':0};joining.notices=notices(['2026-09'],'another-employee').map(n=>({...n,entries:n.entries.map(e=>({...e,employeeName:'검증기존직원'}))}));
 row=researcherData({...joining,final:true}).blocks[0].cells[0];
 assert.equal(row[2].cached,0);assert.equal(row[2].state,'confirmed');assert.equal(row[3].value,0);assert.equal(row[3].state,'confirmed');
 const ceo=fixture(['2026-09']);ceo.employees[0]={...ceo.employees[0],id:'2',name:'SYNTHETIC_PERSON_1',insuranceExemptions:['employment','accident']} as typeof ceo.employees[number] & {insuranceExemptions:string[]};
 ceo.project.allocations[0].employeeId='2';ceo.profiles[0].employeeId='2';
 ceo.notices=notices(['2026-09'],'2').filter(item=>item.type==='health'||item.type==='pension');
 row=researcherData({...ceo,final:true}).blocks[0].cells[0];
 assert.equal(row[2].cached,355000);assert.equal(row[2].state,'confirmed');
});

test('각 셀의 자료 확정 여부를 구분하며 미래월은 실제 자료가 있어도 예측 표시',()=>{
 const input=fixture(['2026-09','2026-10','2026-11']);
 input.notices=notices(['2026-09','2026-11']);
 const rows=researcherData(input).blocks[0].cells;
 assert.ok(rows[0].every(cell=>cell.state==='confirmed'));
 assert.equal(rows[1][0].state,'confirmed');assert.equal(rows[1][4].state,'confirmed');
 for(const index of [1,2,5,6])assert.equal(rows[1][index].state,'forecast');
 assert.equal(rows[1][3].state,'confirmed','현재 자격이 확인된 퇴직급여는 보험 예측 여부와 독립');
 assert.ok(rows[2].every(cell=>cell.state==='forecast'),'미래월은 전체 흰색');
});

test('퇴직급여 예상은 흰색, 기존 1배·1.1배 지급은 확정 급여·참여율만으로 판정',()=>{
 const input=fixture(['2026-09']);
 input.project={...input.project,laborMethod:'legacy',multiplier:true,phases:[{id:'one',start:'2026-07',end:'2027-06'}],start:'2026-07',end:'2027-06'};
 input.phase={start:'2026-09',end:'2026-09',label:'1차년도'};
 input.employees[0].joined='2026-03';input.profiles[0].hireDate='2026-03-01';
 input.notices=notices(['2026-08']);
 const row=researcherData(input).blocks[0].cells[0];
 assert.equal(row[2].state,'forecast');assert.equal(row[3].state,'forecast');assert.equal(row[3].cached,250000);
 assert.equal(row[5].state,'forecast');assert.equal(row[6].state,'confirmed');assert.equal(row[6].cached,660000);
 const single=researcherData({...input,project:{...input.project,multiplier:false}}).blocks[0].cells[0];
 assert.equal(single[2].state,'forecast');assert.ok((single[2].cached??0)>0);assert.equal(single[3].state,'confirmed');
 assert.equal(single[5].state,'confirmed');assert.equal(single[6].state,'confirmed');assert.equal(single[6].cached,600000);
 assert.equal(single[5].formula,'ROUNDDOWN({gross}*{rate},0)');
});

test('11월 등록 보험은 1배 출력에서도 실제 합계를 보이고 지급액에는 가산하지 않음',()=>{
 const input=fixture(['2026-11']);input.asOfDate='2026-11-25';input.project.laborMethod='legacy';
 const row=researcherData(input).blocks[0].cells[0];
 assert.equal(row[2].cached,377000);assert.equal(row[2].formula,'200000+20000+135000+12000+10000');assert.equal(row[2].state,'confirmed');
 assert.equal(row[5].cached,600000);assert.equal(row[6].cached,600000);
 input.notices=[];const missing=researcherData(input).blocks[0].cells[0];assert.equal(missing[2].value,'확인 필요');assert.equal(missing[2].state,'missing');assert.equal(missing[6].cached,600000);
});

test('0%의 누락 정보는 미확정으로 남고 한도·지급에 확인 필요 문자열을 곱하지 않음',()=>{
 const input=fixture(['2026-09']);input.notices=[];input.project.allocations[0].rates={'2026-09':0};
 const row=researcherData(input).blocks[0].cells[0];
 assert.equal(row[0].state,'confirmed');assert.equal(row[1].state,'missing');assert.equal(row[2].state,'missing');
 assert.equal(row[1].value,'확인 필요');assert.equal(row[2].value,'확인 필요');
 for(const index of [4,5,6,7]){assert.equal(row[index].value,0);assert.equal(row[index].formula,undefined);assert.equal(row[index].state,'confirmed');}
 assert.throws(()=>researcherData({...input,final:true}),/최종본은 확인/,'0% 정보도 실제자료 없는 최종본으로 위장하지 않음');
 delete input.employees[0].salaries['2026-09'];
 const missing=researcherData(input).blocks[0].cells[0];
 assert.equal(missing[0].state,'missing');assert.equal(missing[3].state,'missing');assert.equal(missing[3].formula,undefined);
});

test('현금·현물·청년의무 100%·기존 계산별 지급액과 총합은 기존 엔진과 동일',()=>{
 const input=fixture(['2026-09','2026-10','2026-11']);
 input.project.allocations[0]={...input.project.allocations[0],kind:'MIX',rates:{'2026-09':32.45,'2026-10':10.05,'2026-11':0},monthKinds:{'2026-10':'현물'}};
 const before=JSON.stringify(input);
 for(const mode of ['actual','single','uplift','youth'] as const){
  const project={...input.project,laborMethod:mode==='actual'||mode==='youth'?'actual-insurance' as const:'legacy' as const,multiplier:mode==='uplift',allocations:input.project.allocations.map(allocation=>({...allocation,youthNew:mode==='youth'}))};
  const data=researcherData({...input,project}),rows=data.blocks[0].cells;
  const expected=aggregateLabor(data.months.map(month=>calculateLaborMonth({project,employee:input.employees[0],month,asOfDate:input.asOfDate,notices:input.notices,employment:input.profiles[0]})));
  assert.equal(rows.reduce((total,row)=>total+(number(row[6])??0),0),expected.cash,`${mode} 현금 합계`);
  assert.equal(rows.reduce((total,row)=>total+(number(row[7])??0),0),expected.inkind,`${mode} 현물 합계`);
 }
 assert.equal(JSON.stringify(input),before);
});
