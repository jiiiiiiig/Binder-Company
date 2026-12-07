import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildRedactionPlan } from '../app/hr/evidence.ts';
import { geometryFromPdfJs } from '../app/hr/pdf-geometry.ts';
import { insuranceContentPages,isBlankInsurancePage,isImageInsurancePage,parseInsuranceLayout,type PdfLayoutPage,type PdfText } from '../app/hr/pdf-layout.ts';

const token=(text:string,x:number,y:number,width=70):PdfText=>({text,x,y,width,height:10});
function chrome(pageNumber:number,total=3):PdfText[]{
 return [token('2026. 10. 29. 10:00',15,10,125),token('보험내역 조회',200,10,100),
  token('https://example.invalid/insurance',15,778,250),token(`${pageNumber}/${total}`,550,778,30)];
}
function emptyPage(pageNumber=2):PdfLayoutPage{
 return {width:600,height:800,text:chrome(pageNumber),lines:[],hasNonTextPaint:false};
}
function employmentPage(name:string,pageNumber=1):PdfLayoutPage{
 return {width:600,height:800,hasNonTextPaint:true,
  text:[...chrome(pageNumber),token('(고용)근로자내역',10,50,130),token('부과년도:',20,80,60),token('2026년',100,80,45),
   token('부과월:',200,80,50),token('9월',265,80,30),token('근로자명',50,140),token('보험료합계',250,140),token(name,50,220),
   ...['10','20','30','60'].map((value,index)=>token(value,280,190+index*25,25))],
  lines:[...[30,200,400].map(x=>({x1:x,y1:130,x2:x,y2:310})),...[130,175,310].map(y=>({x1:30,y1:y,x2:400,y2:y}))]};
}

test('보험 PDF 빈 페이지: 같은 인쇄 머리말·꼬리말만 있고 페이지 번호만 다른 페이지는 허용',()=>{
 const reference=employmentPage('가상가'),blank=emptyPage();
 assert.equal(isBlankInsurancePage(blank,reference),true);
 const normalized={...blank,text:blank.text.map(t=>({...t,text:t.text==='보험내역 조회'?'보험 내역\t조회':t.text}))};
 assert.equal(isBlankInsurancePage(normalized,reference),true,'인쇄 문구의 공백 분할은 같은 내용');
 assert.equal(isBlankInsurancePage({...blank,text:[]},reference),true,'실제 텍스트와 페인트가 없는 빈 페이지');
 assert.equal(isBlankInsurancePage({...blank,text:[...blank.text,token('확인되지 않은 안내',200,10)]},reference),false,'알 수 없는 가장자리 문구는 숨기지 않음');
 assert.equal(isBlankInsurancePage(blank,{...reference,text:reference.text.filter(t=>t.y>40&&t.y<760)}),false,'첫 페이지에서 확인하지 못한 인쇄 문구를 추정하지 않음');
});

test('보험 PDF 빈 페이지: 스캔·이미지·벡터·본문·신뢰 메타데이터 누락은 건너뛰지 않음',()=>{
 const reference=employmentPage('가상가'),blank=emptyPage();
 assert.equal(isBlankInsurancePage({...blank,hasNonTextPaint:undefined},reference),false);
 assert.equal(isBlankInsurancePage({...blank,hasNonTextPaint:true},reference),false,'원문 텍스트가 없어도 스캔/이미지 페인트가 있으면 오류로 유지');
 assert.equal(isBlankInsurancePage({...blank,text:[],hasNonTextPaint:true},reference),false);
 assert.equal(isBlankInsurancePage({...blank,text:[...blank.text,token('판독되지 않은 본문',50,250)]},reference),false);
 assert.equal(isBlankInsurancePage({...blank,text:[...blank.text,token('0',280,250,15)]},reference),false,'금액 0도 실제 본문');
});

test('보험 PDF 빈 페이지: 중간 빈 페이지를 건너뛰어도 원본 페이지와 행 인덱스·마스킹 유지',()=>{
 const pages=[employmentPage('가상가',1),emptyPage(2),employmentPage('가상나',3)];
 const parsed=parseInsuranceLayout(pages,'employment');
 assert.equal(parsed.month,'2026-09');assert.deepEqual(parsed.people.map(p=>p.name),['가상가','가상나']);
 assert.strictEqual(parsed.pages,pages);assert.equal(parsed.pages.length,3);
 assert.deepEqual(parsed.people.map(p=>p.fragments.map(f=>f.page)),[[0],[2]]);
 const rows=parsed.people.flatMap(p=>p.fragments.map(f=>({...f,employeeId:p.key})));
 const plan=buildRedactionPlan(parsed.pages,rows,parsed.people.map(p=>p.key));
 assert.deepEqual(plan.map(p=>p.page),[0,1,2]);assert.deepEqual(plan.map(p=>p.remove),[false,true,false]);
});

test('보험 PDF 빈 페이지: 내용이 있는데 제목 열을 못 읽는 페이지는 페이지 번호와 함께 차단',()=>{
 const reference=employmentPage('가상가'),unrecognized={...emptyPage(2),text:[...chrome(2),token('직원 본문을 읽을 수 없음',50,220)]};
 assert.throws(()=>parseInsuranceLayout([reference,unrecognized],'employment'),error=>
  error instanceof Error&&/2페이지/.test(error.message)&&/근로자명/.test(error.message));
 assert.throws(()=>parseInsuranceLayout([reference,{...emptyPage(2),text:[],hasNonTextPaint:true}],'employment'),/2페이지/);
});
test('다른 인쇄 양식의 페이지 카운터와 앞뒤 빈쪽을 예시 파일 없이 구분한다',()=>{
 for(const counter of [(n:number)=>`Page ${n} of 4`,(n:number)=>String(n),(n:number)=>`${n}쪽`]){
  const page=(n:number,content=false):PdfLayoutPage=>({...content?employmentPage('예시가',n):emptyPage(n),pageNumber:n,pageCount:4,text:(content?employmentPage('예시가',n):emptyPage(n)).text.map(t=>t.x===550?{...t,text:counter(n)}:t)});
  const pages=[{width:600,height:800,text:[],lines:[],hasNonTextPaint:false},page(2,true),page(3),page(4)];
  const parsed=parseInsuranceLayout(pages,'employment');assert.equal(parsed.people.length,1);assert.equal(parsed.people[0].fragments[0].page,1);assert.strictEqual(parsed.pages,pages);
 }
 const reference={...employmentPage('예시가'),pageNumber:1,pageCount:2},zero={...emptyPage(),pageNumber:2,pageCount:2,text:[token('0',550,778,30)]};assert.equal(isBlankInsurancePage(zero,reference),false,'0원을 페이지 번호로 취급하지 않는다');
});
test('이미지 OCR 경로는 검증한 빈쪽과 인쇄 여백을 구분하고 실제 본문은 보존한다',()=>{
 const image:PdfLayoutPage={width:600,height:800,text:chrome(1),lines:[],hasNonTextPaint:true};
 const blank={...emptyPage(),hasNonTextPaint:true,bodyVerifiedEmpty:true};
 assert.equal(isImageInsurancePage(image),true);assert.equal(insuranceContentPages([image,blank]).length,1);
 assert.equal(isImageInsurancePage({...image,text:[...image.text,token('실제 본문',30,250)]}),false);
 assert.equal(isBlankInsurancePage({...image,text:[],pageVerifiedEmpty:true},image),true);
 assert.equal(isBlankInsurancePage({...image,text:[token('실제 글자',30,250)],pageVerifiedEmpty:true},image),false);
 assert.equal(isBlankInsurancePage({...image,width:NaN,text:[],pageVerifiedEmpty:true},image),false);
 assert.throws(()=>parseInsuranceLayout([{...image,text:[],pageVerifiedEmpty:true}],'pension'),/읽을 내용/);
});

const codes={save:1,restore:2,transform:3,constructPath:4,clip:5,eoClip:6,endPath:7,stroke:8,fill:9,fillStroke:10,
 paintImageXObject:11,paintInlineImageXObject:12,paintImageMaskXObject:13,paintImageXObjectRepeat:14,
 paintImageMaskXObjectRepeat:15,paintSolidColorImageMask:16,shadingFill:17,showText:18};
const rectangle=new Float32Array([0,20,20,1,100,20,1,100,100,1,20,100,4]);
function geometry(fnArray:number[],argsArray:unknown[][]){
 return geometryFromPdfJs({width:600,height:800,transform:[1,0,0,1,0,0],items:[],ops:{fnArray,argsArray},codes});
}

test('보험 PDF 그래픽: 클립·endPath는 페인트가 아니며 기존 행 좌표용 경계는 보존',()=>{
 for(const paint of [codes.clip,codes.eoClip,codes.endPath]){
  const page=geometry([codes.eoClip,codes.constructPath],[[],[paint,[rectangle]]]);
  assert.equal(page.hasNonTextPaint,false,`clip paint ${paint}`);assert.equal(page.lines.length,paint===codes.endPath?4:0);
 }
 assert.equal(geometry([],[]).hasNonTextPaint,false);
});

test('보험 PDF 그래픽: 실제 벡터·이미지·쉐이딩·Type3 글리프를 빈 페이지로 오인하지 않음',()=>{
 for(const paint of [codes.stroke,codes.fill,codes.fillStroke,999]){
  assert.equal(geometry([codes.constructPath],[[paint,[rectangle]]]).hasNonTextPaint,true,`vector paint ${paint}`);
 }
 for(const fn of [codes.paintImageXObject,codes.paintInlineImageXObject,codes.paintImageMaskXObject,codes.paintImageXObjectRepeat,
  codes.paintImageMaskXObjectRepeat,codes.paintSolidColorImageMask,codes.shadingFill]){
  assert.equal(geometry([fn],[[]]).hasNonTextPaint,true,`image/shading ${fn}`);
 }
 assert.equal(geometry([codes.showText],[[[{operatorListId:'qa-type3-char'}]]]).hasNonTextPaint,true,'Type3 글리프 내부에 그림이 있을 수 있음');
  assert.equal(geometry([codes.showText],[[[{fontChar:'x',unicode:''}]]]).hasNonTextPaint,true,'문자 매핑이 없는 일반 글리프도 빈 장으로 추정하지 않음');
});
