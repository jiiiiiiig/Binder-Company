import assert from 'node:assert/strict';
import {test} from 'node:test';
import {parseInsuranceLayout,type PdfLayoutPage,type PdfText} from '../app/hr/pdf-layout.ts';
import {buildRedactionPlan} from '../app/hr/evidence.ts';

// Public NHIS print guidance only; no source employee names, identifiers or amounts.
const guidance=[
 '※300인 단위로 출력되오니 페이지를 변경한 후 프린트 버튼을 눌러주시기 바랍니다.',
 '국민건강보험공단에서 당해 사업장에 부과한 개인별 건강보험료(노인장기요양보험료) 산출내역(가입자부담) 입니다.',
 'Excel File 다운로드',
 '프린트',
 '산출내역관련 문의전화 : 건강보험공단 1577-1000',
 '개인별 고지보험료는 환급금이자가 미포함된 금액입니다.',
];
const token=(text:string,x:number,y:number,width=100):PdfText=>({text,x,y,width,height:10});
function margins(page:number,total:number):PdfText[]{
 return [token('2026. 10. 29. 10:00',15,10,125),token('고지내역조회 | 국민건강보험',200,10,180),
  token('https://si4n.nhis.or.kr/jpbc/JpBca00201.do#popup',15,778,350),token(`${page}/${total}`,550,778,30)];
}
function dataPage(name='가상가',number=1,total=2):PdfLayoutPage{
 return {width:600,height:800,hasNonTextPaint:true,
  text:[...margins(number,total),token('개인별건강보험고지산출내역',10,50,180),token('202606',10,80,45),
   token('성명',50,140,70),token('고지보험료',250,140,70),token(name,50,220,70),
   token('200',280,200,25),token('20',280,250,25)],
  lines:[...[30,200,400].map(x=>({x1:x,y1:130,x2:x,y2:310})),...[130,175,310].map(y=>({x1:30,y1:y,x2:400,y2:y}))]};
}
function appendix(lines:string[]=guidance,number=2,total=2):PdfLayoutPage{
 return {width:600,height:800,hasNonTextPaint:true,
  text:[...margins(number,total),...lines.map((value,i)=>token(value,25,60+i*30,540))],lines:[]};
}

test('건강보험 이름 열 정책: 성명 없는 안내문·알 수 없는 본문은 내용을 사용하지 않고 제외한다',()=>{
 // Explicit user policy: the page is excluded because it has no recognized name header, not its wording.
 for(const body of [guidance,guidance.slice(2,4),guidance.slice(2),['알 수 없는 안내문','0','200,000','가상직원']]){
  const pages=[dataPage(),appendix(body)];
  const result=parseInsuranceLayout(pages,'health');
  assert.equal(result.month,'2026-06');assert.equal(result.people.length,1);
  assert.equal(result.people[0].name,'가상가');
  assert.deepEqual(result.people[0].source,{type:'health',healthBilledTotal:200,careBilledTotal:20});
  assert.strictEqual(result.pages,pages);assert.equal(result.pages.length,2);
  assert.deepEqual(result.people[0].fragments,[{page:0,top:175,bottom:310}]);
  const rows=result.people.flatMap(person=>person.fragments.map(fragment=>({...fragment,employeeId:person.key})));
  assert.deepEqual(buildRedactionPlan(result.pages,rows,['row-1']).map(page=>page.remove),[false,true]);
 }
});

test('건강보험 이름 열 정책: 첫째·중간 페이지를 제외해도 남은 표의 원본 페이지 인덱스를 유지한다',()=>{
 const pages=[appendix(['앞쪽 안내문'],1,4),dataPage('가상가',2,4),appendix(['중간 안내문'],3,4),dataPage('가상나',4,4)];
 const result=parseInsuranceLayout(pages,'health');
 assert.strictEqual(result.pages,pages);assert.equal(result.pages.length,4);assert.equal(result.month,'2026-06');
 assert.deepEqual(result.people.map(person=>person.name),['가상가','가상나']);
 assert.deepEqual(result.people.map(person=>person.fragments.map(fragment=>fragment.page)),[[1],[3]]);
 const rows=result.people.flatMap(person=>person.fragments.map(fragment=>({...fragment,employeeId:person.key})));
 assert.deepEqual(buildRedactionPlan(result.pages,rows,result.people.map(person=>person.key)).map(page=>page.remove),[true,false,true,false]);
});

test('건강보험 이름 열 정책: 이미지·본문이 있어도 성명 없는 페이지의 값은 합산하지 않는다',()=>{
 const unknown={...appendix(['가상숨김','999,999']),lines:[{x1:0,y1:200,x2:600,y2:200}]};
 const image={width:600,height:800,text:[],lines:[],hasNonTextPaint:true};
 for(const candidate of [unknown,image]){
  const pages=[dataPage('가상가',1,3),candidate,dataPage('가상나',3,3)],result=parseInsuranceLayout(pages,'health');
  assert.deepEqual(result.people.map(person=>person.name),['가상가','가상나']);
  assert.deepEqual(result.people.map(person=>person.source),[{type:'health',healthBilledTotal:200,careBilledTotal:20},{type:'health',healthBilledTotal:200,careBilledTotal:20}]);
  assert.deepEqual(result.people.map(person=>person.fragments[0].page),[0,2]);
 }
});

test('건강보험 이름 열 정책: 모호한 성명 열은 차단하며 성·명으로 분리된 정상 제목은 읽는다',()=>{
 const normal=dataPage(),ambiguous={...normal,text:[...normal.text,token('성명',90,140,30)]};
 assert.throws(()=>parseInsuranceLayout([ambiguous],'health'),'둘 이상의 이름 제목은 임의로 건너뛰거나 선택하지 않음');
 const split={...normal,text:normal.text.flatMap(t=>t.text==='성명'?[token('성',50,140,10),token('명',70,140,10)]:[t])};
 const result=parseInsuranceLayout([split],'health');
 assert.equal(result.people.length,1);assert.equal(result.people[0].name,'가상가');
 assert.deepEqual(result.people[0].source,{type:'health',healthBilledTotal:200,careBilledTotal:20});
 assert.throws(()=>parseInsuranceLayout([appendix([...guidance,'성명'])],'health'),'성명이 있지만 표를 읽을 수 없으면 오류를 유지');
});

test('건강보험 이름 열 정책: 모든 페이지에 성명이 없으면 실패하고 다른 보험의 필수 열 검증은 유지한다',()=>{
 const noHeader={...dataPage(),text:dataPage().text.filter(t=>t.text!=='성명')};
 assert.throws(()=>parseInsuranceLayout([noHeader,appendix()],'health'),'성명 없는 문서를 빈 결과로 등록하지 않음');
 assert.throws(()=>parseInsuranceLayout([appendix()],'health'));
 const employment:PdfLayoutPage={width:600,height:800,hasNonTextPaint:true,
  text:[...margins(1,2),token('(고용)근로자내역',10,50,130),token('부과년도:',20,80,60),token('2026년',100,80,45),
   token('부과월:',200,80,50),token('9월',265,80,30),token('근로자명',50,140,70),token('보험료합계',250,140,70),token('가상가',50,220,70),
   ...['10','20','30','60'].map((value,i)=>token(value,280,190+i*25,25))],lines:dataPage().lines};
 assert.throws(()=>parseInsuranceLayout([employment,appendix()],'employment'),/2페이지/,'건강보험의 성명 없는 쪽 제외 정책을 고용보험에 확장하지 않음');
});

type SettlementRow={certificate?:string;resident?:string;reason?:string;amounts?:[number,number]};
function settlementPage(rows:SettlementRow[],number=1,total=1):PdfLayoutPage{
 const text:PdfText[]=[...margins(number,total),token('개인별건강보험고지산출내역',10,50,180),token('202607',10,80,45),
  token('성명',80,140,60),token('증번호',170,140,70),token('주민번호',270,140,70),
  token('정산',375,135,30),token('사유',375,145,30),token('고지보험료',480,140,70)];
 rows.forEach((row,i)=>{
  const top=175+i*135;
  text.push(token('가상정산',80,top+45,60));
  if(row.certificate!==undefined)text.push(token(row.certificate,170,top+45,70));
  if(row.resident!==undefined)text.push(token(row.resident,270,top+45,80));
  if(row.reason!==undefined){
   const words=row.reason==='상실지연반환'?['상실','지연','반환']:row.reason==='퇴직정산보험료'?['퇴직','정산','보험','료']:[row.reason];
   for(const y of [top+10,top+75])words.forEach((word,j)=>text.push(token(word,370,y+j*10,80)));
  }
  const amounts=row.amounts||[200,20];
  text.push(token(String(amounts[0]),490,top+25,40),token(String(amounts[1]),490,top+75,40));
 });
 const bottom=175+rows.length*135;
 return {width:600,height:800,hasNonTextPaint:true,text,
  lines:[...[60,160,260,360,460,560].map(x=>({x1:x,y1:130,x2:x,y2:bottom})),
   ...[130,...Array.from({length:rows.length+1},(_,i)=>175+i*135)].map(y=>({x1:60,y1:y,x2:560,y2:y}))]};
}
const loss:SettlementRow={certificate:'10000000001',resident:'000101-1******',reason:'상실지연반환',amounts:[-200,-20]};
const retirement:SettlementRow={...loss,reason:'퇴직정산보험료',amounts:[50,5]};

test('건강보험 정산: 같은 증번호·주민번호와 서로 다른 확인된 정산 사유는 금액을 더하고 모든 행을 보존한다',()=>{
 const pages=[settlementPage([loss,retirement])],result=parseInsuranceLayout(pages,'health');
 assert.equal(result.people.length,1);assert.equal(result.people[0].name,'가상정산');
 assert.deepEqual(result.people[0].source,{type:'health',healthBilledTotal:-150,careBilledTotal:-15});
 assert.deepEqual(result.people[0].fragments,[{page:0,top:175,bottom:310},{page:0,top:310,bottom:445}]);
 assert.strictEqual(result.pages,pages);
 assert.deepEqual(Object.keys(result.people[0]).sort(),['fragments','key','name','source'],'판별에 사용한 식별자는 결과에 보관하지 않음');
});

test('건강보험 정산: 다른 페이지의 동일 인력 정산 행도 합산하고 마스킹 행을 빠뜨리지 않는다',()=>{
 const pages=[settlementPage([loss],1,2),settlementPage([retirement],2,2)],result=parseInsuranceLayout(pages,'health');
 assert.equal(result.people.length,1);assert.deepEqual(result.people[0].fragments.map(fragment=>fragment.page),[0,1]);
 const rows=result.people.flatMap(person=>person.fragments.map(fragment=>({...fragment,employeeId:person.key})));
 const plan=buildRedactionPlan(result.pages,rows,[result.people[0].key]);
 assert.deepEqual(plan.map(page=>page.remove),[false,false]);
 assert.deepEqual(result.people[0].source,{type:'health',healthBilledTotal:-150,careBilledTotal:-15});
});

test('건강보험 정산: 증번호·주민번호가 다르거나 없으면 같은 이름을 임의 합치지 않는다',()=>{
 for(const changed of [{...retirement,certificate:'10000000002'}, {...retirement,resident:'000102-1******'},
  {...retirement,certificate:undefined},{...retirement,resident:undefined}]){
  assert.throws(()=>parseInsuranceLayout([settlementPage([loss,changed])],'health'));
 }
 assert.throws(()=>parseInsuranceLayout([dataPage('가상가',1,2),dataPage('가상가',2,2)],'health'),'식별자 없는 동명이인 차단 유지');
});

test('건강보험 정산: 같은 정산 사유의 중복이나 알 수 없는 사유를 조용히 합산하지 않는다',()=>{
 for(const changed of [{...retirement,reason:loss.reason},{...retirement,reason:undefined},
  {...retirement,reason:'알 수 없는 정산'},{...retirement,reason:'상실지연반환추가'}]){
  assert.throws(()=>parseInsuranceLayout([settlementPage([loss,changed])],'health'));
 }
 assert.throws(()=>parseInsuranceLayout([settlementPage([{...loss,amounts:[Number.MAX_SAFE_INTEGER,0]},{...retirement,amounts:[1,0]}])],'health'),/합계 범위/);
});
