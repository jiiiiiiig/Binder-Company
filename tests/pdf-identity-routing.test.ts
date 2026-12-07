import assert from 'node:assert/strict';import test from 'node:test';import {createRequire} from 'node:module';import {readFileSync} from 'node:fs';import {PDFDocument,StandardFonts,rgb} from 'pdf-lib';import {getDocument,OPS,AnnotationMode} from 'pdfjs-dist/legacy/build/pdf.mjs';
import {prepareIdentityLayout} from '../app/hr/pdf-identity-routing.ts';import {readAllPdfPages} from '../app/hr/pdf-geometry.ts';import {verifyEmptyPdfBody,verifyEmptyPdfPage} from '../app/hr/pdf-blank-render.ts';import {parseIdentityLayout,selectedEvidenceBands} from '../app/hr/pdf-identity-layout.ts';import type {PdfLayoutPage} from '../app/hr/pdf-layout.ts';
const {createCanvas}=createRequire(import.meta.resolve('pdfjs-dist/legacy/build/pdf.mjs'))('@napi-rs/canvas');
const token=(text:string,x:number,y:number,width=24)=>({text,x,y,width,height:8});
function table():PdfLayoutPage{const xs=[20,60,100,140,200,280],ys=[30,60,110,160];return {width:320,height:200,text:[token('성명',105,42),token('검토가람',104,76,30),token('검토나래',104,126,30)],lines:[...xs.map(x=>({x1:x,x2:x,y1:30,y2:160})),...ys.map(y=>({x1:20,x2:280,y1:y,y2:y}))],hasNonTextPaint:true};}
test('native short postambles do not trigger OCR or discard already found names',async()=>{
 for(const top of [36,45,70,80]){const body=table(),tail:PdfLayoutPage={width:600,height:842,text:[token('Print',220,top,60),token('Close',335,top,35)],lines:[{x1:210,x2:300,y1:top+18,y2:top+18}],hasNonTextPaint:true};let scans=0;
  const layout=await prepareIdentityLayout([body,tail],async()=>{scans++;throw new Error('native-postamble-must-not-be-scanned');});assert.equal(scans,0);assert.deepEqual(layout.people.map(p=>p.name),['검토가람','검토나래']);assert.equal(layout.tables[1],null);assert.deepEqual(selectedEvidenceBands(layout,{'row-1':'a','row-2':'b'},['a']).map(b=>b.page),[0]);
 }
});
test('verified blank pages skip OCR; genuine scans and unknown image ink still reach only identity recognition',async()=>{
 const image:PdfLayoutPage={width:320,height:200,text:[],lines:[],hasNonTextPaint:true};const visited:number[]=[];
 const layout=await prepareIdentityLayout([table(),{...image,pageVerifiedEmpty:true},image],async index=>{visited.push(index);const recognized=table();recognized.text=recognized.text.filter(t=>t.text==='성명'||t.text==='검토가람').map(t=>({...t,text:t.text==='검토가람'?'검토다온':t.text}));return {...recognized,recognition:'image'};});assert.deepEqual(visited,[2]);assert.deepEqual(layout.people.map(p=>p.name),['검토가람','검토나래','검토다온']);
 await assert.rejects(prepareIdentityLayout([table(),image],async()=>{throw new Error('identity-scan-failed');}),/identity-scan-failed/);
 const controller=new AbortController();controller.abort();await assert.rejects(prepareIdentityLayout([table()],async()=>table(),controller.signal));
 const during=new AbortController();await assert.rejects(prepareIdentityLayout([image],async()=>{during.abort();return table();},during.signal));
});
test('real native PDF with trailing navigation and white-painted pages prepares without monetary OCR',async()=>{
 const source=await PDFDocument.load(readFileSync('config/demo-documents/insurance-2026-01-health.pdf'));
 for(const style of ['buttons','notes','white']){
  const out=await PDFDocument.create(),[first]=await out.copyPages(source,[0]);out.addPage(first);const {width,height}=first.getSize(),font=await out.embedFont(StandardFonts.Helvetica);first.drawText('example.invalid',{x:25,y:height-22,size:8,font});
  const tail=out.addPage([width,height]);tail.drawRectangle({x:0,y:0,width,height,color:rgb(1,1,1)});
  if(style!=='white')tail.drawText('example.invalid',{x:25,y:height-22,size:8,font});
  if(style==='buttons'||style==='notes'){tail.drawText(style==='buttons'?'Print':'Additional notice',{x:220,y:height-45,size:8,font});tail.drawRectangle({x:210,y:height-60,width:90,height:24,borderColor:rgb(0,0,0),borderWidth:.5});}
  const task=getDocument({data:await out.save(),useSystemFonts:true,verbosity:0});try{const pdf=await task.promise,canvas=()=>createCanvas(1,1),pages=await readAllPdfPages(pdf,OPS,(p,l)=>verifyEmptyPdfBody(p,l,canvas,AnnotationMode.ENABLE),(p,l)=>verifyEmptyPdfPage(p,l,canvas,AnnotationMode.ENABLE));let scans=0;const expected=parseIdentityLayout([pages[0]]).people.length,layout=await prepareIdentityLayout(pages,async()=>{scans++;throw new Error('must-not-scan');});assert.equal(scans,0);assert.ok(expected>0);assert.equal(layout.people.length,expected);assert.ok(layout.people.every(p=>p.fragments.every(f=>f.page===0)));if(style==='white')assert.equal(pages[1].pageVerifiedEmpty,true);}finally{await task.destroy();}
 }
});
