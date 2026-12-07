import test from 'node:test';import assert from 'node:assert/strict';
import {parseInsuranceLayout,type PdfLayoutPage,type PdfText} from '../app/hr/pdf-layout.ts';import {buildRedactionPlan} from '../app/hr/evidence.ts';
import {calculatePayroll} from '../app/hr/payroll.ts';import {calculateLaborMonth} from '../app/hr/labor-engine.ts';import type {InsuranceNotice} from '../app/hr/insurance.ts';
import {readJoinedHealthDraft,confirmFlexibleInsurance,needsFlexibleReview} from '../app/hr/pdf-flexible.ts';

const t=(text:string,x:number,y:number,width=50):PdfText=>({text,x,y,width,height:10});
type Row={kind:string;amount?:string;name?:string;certificate?:string;resident?:string;top:number;bottom:number;open?:boolean;nameY?:number};
function page(rows:Row[],splitHeaders=false):PdfLayoutPage{
 const end=rows.at(-1)!.bottom,text=[t('개인별건강보험고지산출내역',15,45,250),t('202611',15,75)];
 for(const [label,x,width] of [['성명',40,70],['증번호',145,80],['주민번호',250,90],['구분',365,35],['고지보험료',425,80]] as const){
  if(splitHeaders){const middle=Math.ceil(label.length/2);text.push(t(label.slice(0,middle),x,120,width),t(label.slice(middle),x,134,width));}
  else text.push(t(label,x,125,width));
 }
 const lines=[...[30,130,240,350,410,520].map(x=>({x1:x,x2:x,y1:115,y2:end})),{x1:30,x2:520,y1:115,y2:115},{x1:30,x2:520,y1:155,y2:155}];
 for(const row of rows){
  if(row.name)text.push(t(row.name,45,row.nameY??row.top+10,75));
  if(row.certificate)text.push(t(row.certificate,140,row.top+12,90));if(row.resident)text.push(t(row.resident,245,row.top+12,100));
  [...row.kind].forEach((letter,i)=>text.push(t(letter,370,row.top+8+i*12,12)));
  if(row.amount!==undefined)row.amount.split('|').forEach((s,i)=>text.push(t(s,430,row.top+16+i*12,65)));
  if(!row.open)lines.push({x1:350,x2:520,y1:row.bottom,y2:row.bottom});
 }
 return {width:600,height:800,text,lines,hasNonTextPaint:true};
}
const fixture=()=>[
 page([{kind:'건강',amount:'118,630',certificate:'01111111111',resident:'000101-1******',top:155,bottom:725,open:true}]),
 page([{kind:'요양',amount:'15,580',name:'검토가람',certificate:'01111111111',resident:'000101-1******',top:155,bottom:225},{kind:'건강',amount:'232,230',name:'검토나래',certificate:'02222222222',resident:'000202-2******',top:225,bottom:725,open:true}]),
 page([{kind:'요양',amount:'30,510',certificate:'02222222222',resident:'000202-2******',top:155,bottom:225}]),
];
const parse=(pages:PdfLayoutPage[])=>parseInsuranceLayout(pages,'health',true,{reviewIncompleteHealth:true});
function complete(pages:PdfLayoutPage[]){const parsed=parse(pages);assert.equal(parsed.people.length,2);assert.equal(parsed.skippedRows,undefined);assert.equal(parsed.pendingHealthRows,undefined);assert.deepEqual(parsed.people.map(p=>[p.name,p.source]),[['검토가람',{type:'health',healthBilledTotal:118630,careBilledTotal:15580}],['검토나래',{type:'health',healthBilledTotal:232230,careBilledTotal:30510}]]);return parsed;}
test('다음 페이지 요양 쪽에만 이름이 있는 행도 금액을 먼저 묶어 정확히 연결한다',()=>{const parsed=complete(fixture());assert.deepEqual(parsed.people.map(p=>p.fragments.map(f=>f.page)),[[0,1],[1,2]]);assert.ok(!JSON.stringify(parsed).includes('certificate'));});
test('이름이 건강·요양 경계선에 놓여도 합친 이름 셀에서 읽는다',()=>{
 const p=page([{kind:'건강',amount:'118,630',name:'검토가람',nameY:220,top:155,bottom:225},{kind:'요양',amount:'15,580',top:225,bottom:295}]);
 const r=parse([p]);assert.equal(r.people.length,1);assert.equal(r.people[0].name,'검토가람');assert.equal(r.skippedRows,undefined);
});
test('한 이름의 줄바꿈이 건강·요양 구분선을 넘더라도 병합 셀 안에서 복원한다',()=>{
 const p=page([{kind:'건강',amount:'118,630',top:155,bottom:225},{kind:'요양',amount:'15,580',top:225,bottom:295}]);p.text.push(t('검토',45,208,30),t('가람',45,228,30));
 const r=parse([p]);assert.equal(r.people[0]?.name,'검토가람');assert.equal(r.skippedRows,undefined);
});
test('성명·구분·고지보험료 등 제목이 여러 토큰·줄로 나뉘어도 같은 열을 찾는다',()=>{
 const pages=fixture().map((p,i)=>{const rows=i===0?[{kind:'건강',amount:'118,630',certificate:'01111111111',resident:'000101-1******',top:155,bottom:725,open:true}]:i===1?[{kind:'요양',amount:'15,580',name:'검토가람',certificate:'01111111111',resident:'000101-1******',top:155,bottom:225},{kind:'건강',amount:'232,230',name:'검토나래',certificate:'02222222222',resident:'000202-2******',top:225,bottom:725,open:true}]:[{kind:'요양',amount:'30,510',certificate:'02222222222',resident:'000202-2******',top:155,bottom:225}];return page(rows,true);});complete(pages);
});
test('한 금액이 좁은 칸에서 두 줄로 줄바꿈된 경우 천단위 구분을 확인해 복원한다',()=>{const pages=fixture();const money=pages[0].text.find(t=>t.text==='118,630')!;money.text='118,63';pages[0].text.push({...money,text:'0',y:money.y+12});complete(pages);});
test('숫자 간격이 큰 별도 행과 잘못된 쉼표는 붙여서 새 금액을 만들지 않는다',()=>{
 for(const [text,gap] of [['118,63',60],['11,8',12]] as const){const pages=fixture(),money=pages[0].text.find(t=>t.text==='118,630')!;money.text=text;pages[0].text.push({...money,text:'0',y:money.y+gap});const r=parse(pages);assert.ok(r.pendingHealthRows?.some(p=>p.name==='검토가람'&&p.health===null));}
});
test('인쇄 배율·위치·연속 테두리 세그먼트가 달라도 쌍과 금액은 같다',()=>{
 for(const scale of [.7,1,1.3]){
  const pages=fixture().map(p=>({...p,width:p.width*scale+20,height:p.height*scale+20,text:p.text.map(t=>({...t,x:t.x*scale+10,y:t.y*scale+10,width:t.width*scale,height:t.height*scale})),lines:p.lines.flatMap(l=>{const row={x1:l.x1*scale+10,x2:l.x2*scale+10,y1:l.y1*scale+10,y2:l.y2*scale+10};return l.x1===l.x2?[{...row,y2:155*scale+10},{...row,y1:155*scale+10}]:[row];})}));complete(pages);
 }
});
test('실제 빈 장은 중간·마지막에서 무시하고 원본 페이지 인덱스는 유지한다',()=>{
 const pages=fixture(),blank={width:600,height:800,text:[],lines:[],hasNonTextPaint:false};pages.splice(1,0,blank);pages.push(blank);const r=complete(pages);assert.deepEqual(r.people[0].fragments.map(f=>f.page),[0,2]);assert.equal(r.healthPairDiagnostics?.ignoredBlankPages,2);
});
test('빈 장으로 확인되지 않은 이미지·다른 본문은 건너뛰어 직원에게 붙이지 않는다',()=>{
 for(const middle of [{width:600,height:800,text:[],lines:[],hasNonTextPaint:true},{width:600,height:800,text:[t('알 수 없는 본문',50,200)],lines:[],hasNonTextPaint:true}]){const pages=fixture();pages.splice(1,0,middle);const r=parse(pages);assert.ok(!r.people.some(p=>p.name==='검토가람'));assert.ok(r.pendingHealthRows?.length);}
});
test('같은 이름이라도 증번호나 식별 정보가 충돌하면 다른 직원의 두 금액을 합치지 않는다',()=>{
 const pages=fixture();pages[1].text=pages[1].text.map(t=>t.text==='01111111111'?{...t,text:'09999999999'}:t);const r=parse(pages);assert.ok(!r.people.some(p=>p.name==='검토가람'));assert.ok(r.pendingHealthRows?.length);assert.equal(r.redactionVerified,false);
});
test('정상0원·환급은 실제 값으로 보존하고 빠진 값은0원으로 만들지 않는다',()=>{
 for(const value of ['0','-1,230']){const pages=fixture();pages[1].text.find(t=>t.text==='15,580')!.text=value;const r=parse(pages);assert.equal(r.people[0].source.type,'health');if(r.people[0].source.type==='health')assert.equal(r.people[0].source.careBilledTotal,Number(value.replaceAll(',','')));assert.equal(r.skippedRows,undefined);}
 const pages=fixture();pages[1].text=pages[1].text.filter(t=>t.text!=='15,580');assert.ok(parse(pages).pendingHealthRows?.some(p=>p.name==='검토가람'&&p.health===118630&&p.care===null));
});
test('재구성한 양쪽 원본 영역이 증빙 마스킹과 급여·인건비 계산에 모두 연결된다',()=>{
 const parsed=complete(fixture()),rows=parsed.people.flatMap(p=>p.fragments.map(f=>({...f,employeeId:p.key})));const redaction=buildRedactionPlan(parsed.pages,rows,['row-1']);assert.deepEqual(redaction.map(p=>p.remove),[false,false,true]);assert.ok(redaction[1].masks.some(mask=>mask.y>=225));
 const employee={id:'person',name:'검토가람',joined:'2026-10',left:null,salaries:{'2026-11':3000},insuranceExemptions:['pension','employment','accident']};const notice:InsuranceNotice={id:'notice',version:1,type:'health',month:'2026-11',sourceHash:'a'.repeat(64),uploadedAt:'2026-11-25',entries:[{employeeId:employee.id,employeeName:employee.name,source:parsed.people[0].source}]};
 assert.equal(calculatePayroll(employee,'2026-11',[notice],undefined).employerInsurance,134210);
 const project={id:'project',start:'2026-11',end:'2026-11',status:'참여중',multiplier:false,laborMethod:'actual-insurance' as const,phases:[{start:'2026-11',end:'2026-11'}],allocations:[{employeeId:employee.id,kind:'현금' as const,rates:{'2026-11':20}}]};const result=calculateLaborMonth({employee,project,month:'2026-11',asOfDate:'2026-11-25',notices:[notice]});assert.equal(result.employerInsurance,134210);assert.equal(result.amount,626842);assert.deepEqual(result.issues,[]);
});

test('앞쪽 이름 있는 마지막 건강 행을 다음 쪽 머리글 없는 첫 요양 행에 이어 붙인다',()=>{
 const pages=fixture();pages[0].text.push(t('검토가람',45,170,75));pages[1].text=pages[1].text.filter(t=>!['성명','증번호','주민번호','구분','고지보험료','검토가람'].includes(t.text));
 complete(pages);
});
test('표 머리글 일부가 빠지거나 다른 검색 항목의 같은 제목이 있어도 실제 직원 표를 찾는다',()=>{
 const pages=fixture();pages[0].text.push(t('검토가람',45,170,75));
 for(const p of pages)p.text.push(t('성명',10,20),t('구분',200,25),t('고지보험료',420,30));
 pages[1].text=pages[1].text.filter(t=>!(t.text==='성명'&&t.y===125));complete(pages);
});
test('다음 쪽에 남은 이름·식별번호의 잘린 조각을 새 직원으로 오인하지 않는다',()=>{
 const pages=fixture();pages[0].text.push(t('검토가람',45,170,75));pages[1].text=pages[1].text.filter(t=>t.text!=='검토가람').map(t=>t.text==='01111111111'?{...t,text:'1111'}:t.text==='000101-1******'?{...t,text:'***'}:t);pages[1].text.push(t('람',45,167,15));complete(pages);
});
test('생략된 머리글 다음에 새 건강 행이나 다른 직원이 먼저 나오면 앞사람의 요양으로 붙이지 않는다',()=>{
 const pages=fixture();pages[0].text.push(t('검토가람',45,170,75));pages[1].text=pages[1].text.filter(t=>!['성명','증번호','주민번호','구분','고지보험료'].includes(t.text)).map(t=>t.text==='요'?{...t,text:'건'}:t.text==='양'?{...t,text:'강'}:t);const r=parse(pages);assert.ok(!r.people.some(p=>p.name==='검토가람'));assert.ok(r.pendingHealthRows?.length);
});

test('로컬 OCR도 페이지별로 끊지 않고 건강·요양을 한 직원으로 유지한다',()=>{
 const pages=fixture().map(page=>({...page,recognition:'image' as const,text:page.text.map(word=>({...word,confidence:100}))}));
 pages[0].text.push({...t('검토가람',45,170,75),confidence:100});pages[1].text=pages[1].text.filter(word=>!['성명','증번호','주민번호','구분','고지보험료','검토가람'].includes(word.text));
 const draft=readJoinedHealthDraft(pages,'auto');assert.ok(draft);assert.equal(draft.rows.length,2);assert.equal(draft.healthGeometryVerified,true);assert.ok(draft.rows.every(row=>!needsFlexibleReview(row)));
 const parsed=confirmFlexibleInsurance(draft);assert.deepEqual(parsed.people.map(row=>row.fragments.map(part=>part.page)),[[0,1],[1,2]]);assert.equal(parsed.redactionVerified,undefined);assert.equal(parsed.skippedRows,0);
});

test('이어진 요양 금액의 OCR이 불확실해도 별도 사람으로 만들지 않고 그 항목만 확인한다',()=>{
 const pages=fixture().map(page=>({...page,recognition:'image' as const,text:page.text.map(word=>({...word,confidence:100}))}));pages[1].text.find(word=>word.text==='15,580')!.confidence=90;
 const draft=readJoinedHealthDraft(pages,'health');assert.ok(draft);assert.equal(draft.rows.length,2);assert.deepEqual(Object.entries(draft.rows[0].fields).filter(([,value])=>value.uncertain).map(([key])=>key),['careBilledTotal']);assert.equal(draft.rows[0].fragments?.length,2);
 assert.throws(()=>confirmFlexibleInsurance(draft));const parsed=confirmFlexibleInsurance(draft,{'row-1':{careBilledTotal:'15,580'}});assert.equal(parsed.people.length,2);assert.equal(parsed.people[0].name,'검토가람');assert.equal(parsed.redactionVerified,undefined);
});

test('OCR에서 확인되지 않은 본문 페이지를 빈 장으로 오인해 마스킹 가능으로 표시하지 않는다',()=>{
 const pages=fixture();pages.push({width:600,height:800,text:[],lines:[],hasNonTextPaint:true,recognition:'image'});assert.equal(readJoinedHealthDraft(pages,'health'),null);
});

test('스캔 이름에 겹친 문자가 있어도 증명된 건강·요양 쌍을 유지하고 이름만 확인한 뒤 마스킹한다',()=>{
 const pages=fixture().map(page=>({...page,recognition:'image' as const,text:page.text.map(word=>({...word,confidence:100}))}));pages[1].text.find(word=>word.text==='검토가람')!.text='검토=가람';
 const draft=readJoinedHealthDraft(pages,'health');assert.ok(draft);assert.equal(draft.healthGeometryVerified,true);assert.equal(draft.rows.length,2);assert.deepEqual(Object.entries(draft.rows[0].fields).filter(([,value])=>value.uncertain).map(([key])=>key),['name']);
 const parsed=confirmFlexibleInsurance(draft,{'row-1':{name:'검토가람'}});assert.equal(parsed.people[0].name,'검토가람');assert.equal(parsed.redactionVerified,undefined);assert.deepEqual(parsed.people[0].fragments.map(part=>part.page),[0,1]);
});

test('다음 쪽 첫 요양 구분에서 양 한 글자만 남아도 앞쪽 건강 행과 연결한다',()=>{
 for(const heading of [true,false])for(const letter of ['양','요']){
  const pages=fixture();for(const p of pages.slice(1))p.text=p.text.filter(word=>word.text!==(letter==='양'?'요':'양'));
  if(!heading)for(const p of pages.slice(1))p.text=p.text.filter(word=>!['성명','증번호','주민번호','구분','고지보험료'].includes(word.text));
  const parsed=complete(pages);assert.equal(parsed.healthPairDiagnostics?.positionedCareRows,2);assert.deepEqual(parsed.people[0].fragments.map(f=>f.page),[0,1]);
 }
});

test('스캔의 양 한 글자도 같은 연결 규칙을 사용하고 실제 두 금액과 마스킹 경계를 유지한다',()=>{
 const pages=fixture().map(p=>({...p,recognition:'image' as const,text:p.text.filter(word=>word.text!=='요').map(word=>({...word,confidence:100}))}));
 const draft=readJoinedHealthDraft(pages,'health');assert.ok(draft?.healthGeometryVerified);assert.equal(draft.rows.length,2);const parsed=confirmFlexibleInsurance(draft);assert.equal(parsed.skippedRows,0);assert.equal(parsed.healthPairDiagnostics?.positionedCareRows,2);assert.equal(parsed.people[0].source.type,'health');if(parsed.people[0].source.type==='health')assert.equal(parsed.people[0].source.careBilledTotal,15580);
 const plan=buildRedactionPlan(parsed.pages,parsed.people.flatMap(person=>person.fragments.map(fragment=>({...fragment,employeeId:person.key}))),['row-1']);assert.deepEqual(plan.map(page=>page.remove),[false,false,true]);
});

test('양만 남은 행이라도 다른 직원의 식별번호면 앞사람에게 붙이지 않는다',()=>{
 const pages=fixture();pages[1].text=pages[1].text.filter(word=>word.text!=='요').map(word=>word.text==='01111111111'?{...word,text:'09999999999'}:word);const parsed=parse(pages);assert.ok(!parsed.people.some(person=>person.name==='검토가람'));assert.ok(parsed.pendingHealthRows?.length);assert.equal(parsed.redactionVerified,false);
});

test('같은 직원의 병합 칸은 위치로 연결하고 직원 경계선이나 선행 건강 행이 없으면 붙이지 않는다',()=>{
 const same=page([{kind:'건강',amount:'118,630',name:'검토가람',top:155,bottom:225},{kind:'양',amount:'15,580',top:225,bottom:295}]);assert.equal(parse([same]).people.length,1);
 same.lines.push({x1:30,x2:520,y1:225,y2:225});assert.equal(parse([same]).people.length,0);
 const alone=page([{kind:'양',amount:'15,580',name:'검토가람',top:155,bottom:225}]);assert.equal(parse([alone]).people.length,0);
});

test('같은 병합 칸의 건강과 양은 각각 두 금액이 있을 때만 한 쌍으로 읽는다',()=>{
 const p=page([{kind:'건강양',name:'검토가람',top:155,bottom:295}]);p.text.push(t('118,630',430,168,65),t('15,580',430,208,65));const parsed=parse([p]);assert.equal(parsed.people.length,1);assert.equal(parsed.healthPairDiagnostics?.positionedCareRows,1);assert.equal(parsed.people[0].source.type,'health');if(parsed.people[0].source.type==='health')assert.equal(parsed.people[0].source.careBilledTotal,15580);
});

test('요양 글자가 없거나 OCR이 다른 글자로 읽어도 표 위치만으로 연결한다',()=>{
 for(const text of ['', 'of', '?', 'ㅇ'])for(const headers of [true,false]){
  const pages=fixture();for(const p of pages.slice(1))p.text=p.text.filter(word=>word.text!=='요'&&(headers||!['성명','증번호','주민번호','구분','고지보험료'].includes(word.text))).flatMap(word=>word.text==='양'?(text?[{...word,text,confidence:40}]:[]):[word]);
  const parsed=complete(pages);assert.equal(parsed.healthPairDiagnostics?.positionedCareRows,2);
 }
});

test('위치로 요양을 찾더라도 빠진 금액을 만들거나 다른 직원의 값에 붙이지 않는다',()=>{
 const pages=fixture();pages[1].text=pages[1].text.filter(word=>!['요','양'].includes(word.text)).map(word=>word.text==='01111111111'?{...word,text:'09999999999'}:word);assert.ok(!parse(pages).people.some(person=>person.name==='검토가람'));
 const missing=fixture();missing[1].text=missing[1].text.filter(word=>!['요','양'].includes(word.text)).map(word=>word.text==='15,580'?{...word,text:'15,?'}:word);const pending=parse(missing).pendingHealthRows?.find(row=>row.name==='검토가람');assert.ok(pending);assert.equal(pending.health,118630);assert.equal(pending.care,null);
});

test('페이지별 표 머리글로 열을 찾으므로 인쇄 여백·배율이 달라도 요양을 앞사람에게 연결한다',()=>{
 for(const [scale,offset] of [[1,2.5],[1,6],[.94,18]] as const){
  const pages=fixture();for(let i=1;i<pages.length;i++){const p=pages[i];p.text=p.text.filter(word=>!['요','양'].includes(word.text)).map(word=>({...word,x:word.x*scale+offset,width:word.width*scale}));p.lines=p.lines.map(line=>({...line,x1:line.x1*scale+offset,x2:line.x2*scale+offset}));}
  const parsed=complete(pages);assert.equal(parsed.pendingHealthRows,undefined);const draft=readJoinedHealthDraft(pages,'health');assert.ok(draft?.healthGeometryVerified);assert.ok(draft.rows.every(row=>!needsFlexibleReview(row)));
 }
});

test('머리글이 없는 다음 쪽도 실제 열 테두리의 유일한 이동량을 맞춰 자동 연결한다',()=>{
 for(const shift of [2.5,6,-4]){
  const pages=fixture();for(let i=1;i<pages.length;i++){const p=pages[i];p.text=p.text.filter(word=>!['성명','증번호','주민번호','구분','고지보험료','요','양'].includes(word.text)).map(word=>({...word,x:word.x+shift}));p.lines=p.lines.map(line=>({...line,x1:line.x1+shift,x2:line.x2+shift}));}
  complete(pages);
 }
});

test('머리글 없는 페이지에 같은 열 모양이 두 개 있으면 직원 연결을 임의 선택하지 않는다',()=>{
 const pages=fixture(),p=pages[1];p.text=p.text.filter(word=>!['성명','증번호','주민번호','구분','고지보험료','요','양'].includes(word.text));p.lines.push(...p.lines.map(line=>({...line,x1:line.x1+50,x2:line.x2+50})));const parsed=parse(pages);assert.ok(!parsed.people.some(row=>row.name==='검토가람'));assert.ok(parsed.pendingHealthRows?.length);
});
