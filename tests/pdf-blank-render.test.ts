import assert from 'node:assert/strict';
import { test } from 'node:test';
import { verifyEmptyPdfBody,verifyEmptyPdfPage } from '../app/hr/pdf-blank-render.ts';
import { readAllPdfPages } from '../app/hr/pdf-geometry.ts';
import { hasOnlyInsurancePrintMargins,isBlankInsurancePage,type PdfLayoutPage,type PdfText } from '../app/hr/pdf-layout.ts';

const token=(text:string,x:number,y:number,width=70):PdfText=>({text,x,y,width,height:10});
const chrome=(number:number):PdfText[]=>[token('보험 내역 조회',20,10),token('https://example.invalid/notice',20,778,250),token(`${number}/3`,550,778,30)];
const marginPage=(number=2):PdfLayoutPage=>({width:600,height:800,text:chrome(number),lines:[],hasNonTextPaint:true});
const smallLayout:PdfLayoutPage={width:100,height:200,text:[],lines:[],hasNonTextPaint:true};

function canvasHarness(options:{noContext?:boolean;pixels?:(width:number,height:number)=>Uint8ClampedArray}={}){
 const reads:number[][]=[],contextOptions:unknown[]=[];
 const context={getImageData:(x:number,y:number,width:number,height:number)=>{
  reads.push([x,y,width,height]);
  return {data:options.pixels?options.pixels(width,height):new Uint8ClampedArray(width*height*4).fill(255)};
 }};
 const canvas={width:0,height:0,getContext:(kind:string,attributes:unknown)=>{
  contextOptions.push({kind,attributes});return options.noContext?null:context;
 }};
 let created=0;
 return {canvas,reads,contextOptions,created:()=>created,create:()=>{created++;return canvas as unknown as HTMLCanvasElement;}};
}
function rendererPage(options:{annotations?:unknown[];width?:number;height?:number;renderError?:Error}={}){
 const rendered:Parameters<import('../app/hr/pdf-port.ts').PdfRenderPage['render']>[0][]=[];
 return {rendered,getAnnotations:async()=>options.annotations||[],
  getViewport:({scale}:{scale:number})=>({width:(options.width??100)*scale,height:(options.height??200)*scale}),
  render:(input:Parameters<import('../app/hr/pdf-port.ts').PdfRenderPage['render']>[0])=>{rendered.push(input);return {promise:options.renderError?Promise.reject(options.renderError):Promise.resolve()};},
 };
}

test('보험 빈쪽 렌더: 본문 전체의 정확한 흰색 RGBA만 허용하고 캔버스를 정리한다',async()=>{
 const page=rendererPage(),h=canvasHarness();
 assert.equal(await verifyEmptyPdfBody(page,smallLayout,h.create,37),true);
 assert.equal(h.created(),1);assert.equal(page.rendered.length,1);
 assert.equal(page.rendered[0].annotationMode,37);assert.equal(page.rendered[0].background,'#ffffff');
 assert.deepEqual(h.reads,[[0,20,200,360]],'인쇄 여백을 제외한 본문 전체를 검사');
 assert.deepEqual(h.contextOptions,[{kind:'2d',attributes:{alpha:false,willReadFrequently:true}}]);
 assert.equal(h.canvas.width,0);assert.equal(h.canvas.height,0);
});

test('보험 빈쪽 렌더: 한 픽셀·희미한 254·알파 불투명도 차이도 내용으로 판단한다',async()=>{
 for(const sample of [{channel:0,value:254},{channel:2,value:0},{channel:3,value:254}]){
  const h=canvasHarness({pixels:(width,height)=>{const pixels=new Uint8ClampedArray(width*height*4).fill(255);pixels[pixels.length-4+sample.channel]=sample.value;return pixels;}});
  assert.equal(await verifyEmptyPdfBody(rendererPage(),smallLayout,h.create,0),false,`마지막 픽셀 채널 ${sample.channel} 값 ${sample.value}`);
  assert.equal(h.canvas.width,0);assert.equal(h.canvas.height,0);
 }
 const truncated=canvasHarness({pixels:(width,height)=>new Uint8ClampedArray(width*height*4-1).fill(255)});
 assert.equal(await verifyEmptyPdfBody(rendererPage(),smallLayout,truncated.create,0),false,'일부 픽셀만 반환돼도 빈쪽으로 판단하지 않음');
});

test('보험 빈쪽 렌더: 주석·컨텍스트 실패·과대/비정상 크기는 빈 페이지로 통과하지 않는다',async()=>{
 const annotated=rendererPage({annotations:[{subtype:'Widget'}]}),unused=canvasHarness();
 assert.equal(await verifyEmptyPdfBody(annotated,smallLayout,unused.create,0),false);
 assert.equal(unused.created(),0);assert.equal(annotated.rendered.length,0);
 const noContext=canvasHarness({noContext:true});
 assert.equal(await verifyEmptyPdfBody(rendererPage(),smallLayout,noContext.create,0),false);
 assert.equal(noContext.canvas.width,0);assert.equal(noContext.canvas.height,0);
 for(const dimensions of [{width:1001,height:1000},{width:0,height:200},{width:100,height:NaN},{width:100,height:-1}]){
  const h=canvasHarness(),page=rendererPage(dimensions);
  assert.equal(await verifyEmptyPdfBody(page,smallLayout,h.create,0),false,`크기 ${dimensions.width}×${dimensions.height}`);
  assert.equal(h.created(),0);assert.equal(page.rendered.length,0);
 }
});

test('보험 빈쪽 렌더: 렌더 실패 시 예외를 전파하고 캔버스 메모리를 해제한다',async()=>{
 const h=canvasHarness();
 await assert.rejects(verifyEmptyPdfBody(rendererPage({renderError:new Error('render failed')}),smallLayout,h.create,0),/render failed/);
 assert.equal(h.canvas.width,0);assert.equal(h.canvas.height,0);assert.equal(h.reads.length,0);
});

function extractionDoc(){
 const cleaned:number[]=[],visited:number[]=[],codes={showText:1};
 const texts=[
  [...chrome(1),token('정상 표 본문',50,120)],
  chrome(2),
  [...chrome(3),token('헤더 없는 실제 본문',50,220)],
 ];
 const doc={numPages:3,getPage:async(number:number)=>{visited.push(number);return {
  number,getViewport:()=>({width:600,height:800,transform:[1,0,0,1,0,0]}),
  getTextContent:async()=>({items:texts[number-1].map(t=>({str:t.text,transform:[1,0,0,t.height,t.x,t.y+t.height],width:t.width}))}),
  getOperatorList:async()=>({fnArray:[codes.showText],argsArray:[[[{operatorListId:'qa-type3-print-glyph'}]]]}),
  cleanup:()=>cleaned.push(number),
 };}};
 return {doc,codes,cleaned,visited};
}

test('보험 빈쪽 렌더: 맞는 인쇄 여백의 Type3 페이지에만 검증기를 호출하고 페이지 인덱스를 유지한다',async()=>{
 const source=extractionDoc(),verified:number[]=[];
 const pages=await readAllPdfPages(source.doc,source.codes,async(page,layout)=>{
  verified.push(page.number);assert.equal(layout.hasNonTextPaint,true);return true;
 });
 assert.deepEqual(source.visited,[1,2,3]);assert.deepEqual(source.cleaned,[1,2,3]);assert.deepEqual(verified,[2]);
 assert.equal(pages.length,3);assert.equal(pages[0].bodyVerifiedEmpty,undefined);assert.equal(pages[1].bodyVerifiedEmpty,true);
 assert.equal(pages[2].bodyVerifiedEmpty,undefined);assert.equal(isBlankInsurancePage(pages[1],pages[0]),true);
 assert.equal(isBlankInsurancePage(pages[2],pages[0]),false,'본문이 있으면 렌더 검증에 우회시키지 않음');
 const rejected=extractionDoc(),notWhite=await readAllPdfPages(rejected.doc,rejected.codes,async()=>false);
 assert.equal(notWhite[1].bodyVerifiedEmpty,false);assert.equal(isBlankInsurancePage(notWhite[1],notWhite[0]),false);
});

test('보험 빈쪽 렌더: 검증 완료 표식이 있어도 알려진 여백 이외 텍스트는 건너뛰지 않는다',()=>{
 const reference={...marginPage(1),text:[...chrome(1),token('과제 보험 본문',50,120)]};
 const candidate={...marginPage(2),bodyVerifiedEmpty:true};
 assert.equal(hasOnlyInsurancePrintMargins(candidate,reference),true);
 assert.equal(isBlankInsurancePage(candidate,reference),true);
 assert.equal(isBlankInsurancePage({...candidate,bodyVerifiedEmpty:undefined},reference),false);
 assert.equal(isBlankInsurancePage({...candidate,text:[...candidate.text,token('추가 본문',20,250)]},reference),false);
 assert.equal(isBlankInsurancePage({...candidate,text:[...candidate.text,token('알 수 없는 머리말',300,10)]},reference),false);
});

test('보험 빈쪽 렌더: 검증기 예외는 추출을 중단하고 현재 페이지까지 정리한다',async()=>{
 const source=extractionDoc();
 await assert.rejects(readAllPdfPages(source.doc,source.codes,async()=>{throw new Error('verification failed');}),/verification failed/);
 assert.deepEqual(source.visited,[1,2]);assert.deepEqual(source.cleaned,[1,2]);
});

test('보험 빈쪽 렌더: 일반 그리기 연산 없이 주석만 있는 페이지도 자동 제외하지 않는다',async()=>{
 const source=extractionDoc();
 const doc={...source.doc,getPage:async(number:number)=>{
  const page=await source.doc.getPage(number);
  return {...page,getOperatorList:async()=>({fnArray:[],argsArray:[]}),getAnnotations:async()=>number===2?[{subtype:'Widget'}]:[]};
 }};
 const pages=await readAllPdfPages(doc,source.codes);
 assert.equal(pages[1].hasNonTextPaint,true);
 assert.equal(isBlankInsurancePage(pages[1],pages[0]),false);
});
test('전체 빈쪽 검증은 첫 장·스캔 이미지에도 적용하며 여백의 한 픽셀도 확인한다',async()=>{
 const h=canvasHarness();assert.equal(await verifyEmptyPdfPage(rendererPage(),smallLayout,h.create,0),true);assert.deepEqual(h.reads,[[0,0,200,400]]);
 const marginInk=canvasHarness({pixels:(width,height)=>{const p=new Uint8ClampedArray(width*height*4).fill(255);p[0]=254;return p;}});assert.equal(await verifyEmptyPdfPage(rendererPage(),smallLayout,marginInk.create,0),false);
 const visited:number[]=[];const doc={numPages:2,getPage:async(n:number)=>({number:n,getViewport:()=>({width:100,height:200,transform:[1,0,0,1,0,0]}),getTextContent:async()=>({items:[]}),getOperatorList:async()=>({fnArray:[1],argsArray:[[]]}),getAnnotations:async()=>[],cleanup:()=>visited.push(n)})};
 const verified:number[]=[];const pages=await readAllPdfPages(doc,{paintImageXObject:1},undefined,async(page)=>{verified.push(page.number);return page.number===1;});assert.deepEqual(verified,[1,2]);assert.deepEqual(visited,[1,2]);assert.equal(pages[0].pageVerifiedEmpty,true);assert.equal(pages[1].pageVerifiedEmpty,false);assert.equal(pages[1].pageNumber,2);assert.equal(pages[1].pageCount,2);
});
test('인쇄 여백의 순수 링크만 허용하고 본문 링크·주석 표시·폼 값은 무시하지 않는다',async()=>{
 const link={subtype:'Link',hasAppearance:false,rect:[10,2,90,8]};
 const make=(annotation:unknown)=>({...rendererPage({annotations:[annotation]}),getViewport:({scale}:{scale:number})=>({width:100*scale,height:200*scale,transform:[1,0,0,1,0,0]})});
 assert.equal(await verifyEmptyPdfBody(make(link),smallLayout,canvasHarness().create,0),true);
 for(const change of [{rect:[10,20,90,40]},{hasAppearance:true},{subtype:'Widget'},{hasAppearance:undefined},{rect:[10,NaN,90,8]}])assert.equal(await verifyEmptyPdfBody(make({...link,...change}),smallLayout,canvasHarness().create,0),false);
});
