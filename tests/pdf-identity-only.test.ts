import assert from 'node:assert/strict';
import test from 'node:test';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {getDocument,OPS} from 'pdfjs-dist/legacy/build/pdf.mjs';
import {PDFDocument} from 'pdf-lib';
import {readAllPdfPages} from '../app/hr/pdf-geometry.ts';
import {joinTableRules,parseIdentityLayout,selectedEvidenceBands,paintIdentityEvidence} from '../app/hr/pdf-identity-layout.ts';
import {insuranceNameMapping} from '../app/hr/name-links.ts';
import {EvidenceSession} from '../app/hr/evidence-session.ts';
import type {PdfLayoutPage,PdfLine} from '../app/hr/pdf-layout.ts';
const {createCanvas}=createRequire(import.meta.resolve('pdfjs-dist/legacy/build/pdf.mjs'))('@napi-rs/canvas');
const token=(text:string,x:number,y:number,width=20)=>({text,x,y,width,height:8});
function page(second=false,delta=0):PdfLayoutPage{
 const xs=[20,60,100,140,200,280],lines:PdfLine[]=[];
 // Separate touching strokes per printed cell, including a split name rowspan.
 for(const x of xs)lines.push({x1:x+delta,x2:x+delta,y1:30,y2:160});
 for(const y of [30,60,...(second?[100,160]:[120])])for(let i=0;i<xs.length-1;i++)lines.push({x1:xs[i]+delta,x2:xs[i+1]+delta,y1:y,y2:y});
 for(const y of second?[130]:[90,160])for(let i=3;i<xs.length-1;i++)lines.push({x1:xs[i]+delta,x2:xs[i+1]+delta,y1:y,y2:y});
 const text=[token('순번',25,42),token('주민번호',62,42,30),token('성명',105,42),token('구분',145,42),token('고지보험료',205,42,55)];
 if(second)text.push(token('양',145,76),token('검토다온',104,115,30));
 else text.push(token('검토가람',104,75,30),token('검토나래',104,132,30));
 // Arbitrary nonnumeric monetary cells must never block or change identity parsing.
 text.push(token('??? no amount',205,76,60),token('wrong total',205,136,60));
 return {width:320,height:200,lines,text:text.map(t=>({...t,x:t.x+delta})),hasNonTextPaint:true};
}
test('identity only: joins per-cell rules and attaches cut care regardless of its label or amount text',()=>{
 for(const care of ['', '양', '요양', 'unrecognized'])for(const delta of [0,6,-3]){
  const next=page(true,delta);next.text=next.text.filter(t=>t.x<140+delta||t.x>200+delta);next.text.push(token(care,145+delta,76));
  const parsed=parseIdentityLayout([page(),next]);assert.deepEqual(parsed.people.map(p=>p.name),['검토가람','검토나래','검토다온']);
  assert.deepEqual(parsed.people[1].fragments.map(f=>[f.page,f.top,f.bottom]),[[0,120,160],[1,60,100]]);assert.equal(parsed.unidentifiedRows,0);
  assert.equal(parsed.people.some(p=>'source'in p),false);
 }
});
test('new identity or unrelated table is never attached to a prior employee, and blank pages interrupt carry',()=>{
 const next=page(true);next.text.push(token('9',25,76));assert.equal(parseIdentityLayout([page(),next]).people[1].fragments.length,1);
 const blank:PdfLayoutPage={width:320,height:200,text:[],lines:[],pageVerifiedEmpty:true};assert.equal(parseIdentityLayout([page(),blank,page(true)]).people[1].fragments.length,1);
 const complete=page();complete.lines.push({x1:20,x2:280,y1:160,y2:160});assert.equal(parseIdentityLayout([complete,page(true)]).people[1].fragments.length,1);
 const rules=joinTableRules([{x1:0,x2:20,y1:10,y2:10},{x1:20,x2:30,y1:10,y2:10},{x1:35,x2:50,y1:10,y2:10}]);assert.equal(rules.length,2);
});
test('both fragments of nonparticipants are white; unknown ink/margins removed; PDF has no text or annotations',async()=>{
 const parsed=parseIdentityLayout([page(),page(true)]),mapping={'row-1':'a','row-2':'b','row-3':'c'};
 const selected=selectedEvidenceBands(parsed,mapping,['b']);assert.equal(selected.length,2);
 const output=await PDFDocument.create();
 for(const index of [0,1]){
  const source=createCanvas(640,400),target=createCanvas(1,1),ctx=source.getContext('2d');ctx.fillStyle='#c01020';ctx.fillRect(0,0,640,400);
  const bands=selected.filter(b=>b.page===index);ctx.fillStyle='#103020';for(const band of bands)ctx.fillRect(band.left*2,band.top*2,(band.right-band.left)*2,(band.bottom-band.top)*2);
  paintIdentityEvidence(source,target,bands,2);const pixels=target.getContext('2d');
  const pixel=(x:number,y:number)=>Array.from(pixels.getImageData(x*2,y*2,1,1).data);
  assert.deepEqual(pixel(150,index?80:140),[16,48,32,255]);assert.deepEqual(pixel(150,index?125:80),[255,255,255,255]);assert.deepEqual(pixel(10,140),[255,255,255,255]);
  const png=await output.embedPng(target.toBuffer('image/png'));output.addPage([320,200]).drawImage(png,{x:0,y:0,width:320,height:200});
 }
 const task=getDocument({data:await output.save()});try{const pdf=await task.promise;assert.equal(pdf.numPages,2);for(let i=1;i<=2;i++){const p=await pdf.getPage(i);assert.equal((await p.getTextContent()).items.length,0);assert.equal((await p.getAnnotations()).length,0);}}finally{await task.destroy();}
 // Same original, different project: only that project's bands are copied anew.
 assert.deepEqual(selectedEvidenceBands(parsed,mapping,['c']).map(f=>f.page),[1]);assert.deepEqual(selectedEvidenceBands(parsed,mapping,['a']).map(f=>f.page),[0]);
 assert.throws(()=>selectedEvidenceBands({...parsed,people:[...parsed.people,{...parsed.people[0],key:'duplicate',fragments:[{...parsed.people[0].fragments[0],top:70}]}]},mapping,['a']));
});
test('exact registry identity and session reuse are independent of amount source and clear securely',()=>{
 const layout=parseIdentityLayout([page(),page(true)]),session=new EvidenceSession(),bytes=new Uint8Array([1,2,3]);
 const original={hash:'pdf-unrelated-to-excel',bytes,month:'2030-01',type:'health' as const,layout};session.put(original);
 const mapping=insuranceNameMapping(layout.people,[{id:'a',name:'등록가람'},{id:'b',name:'검토나래'}],[{documentName:'검토가람',employeeId:'a'}]);
 assert.equal(mapping['row-1'],'a');assert.equal(mapping['row-2'],'b');assert.equal(mapping['row-3'],'');assert.equal(session.get('2030-01','health'),original);
 assert.equal(selectedEvidenceBands(layout,mapping,['a']).length,1);assert.equal(selectedEvidenceBands(layout,mapping,['b']).length,2);
 const replacement={...original,hash:'new-pdf',bytes:new Uint8Array([4,5])};session.put(replacement);assert.deepEqual([...bytes],[0,0,0]);assert.equal(session.entries().length,1);
 session.clear();assert.deepEqual([...replacement.bytes],[0,0]);assert.equal(session.entries().length,0);
});
test('reviewed public PDFs for all four types parse without any monetary model',async()=>{
 for(const type of ['health','pension','employment','accident']){
  const task=getDocument({data:new Uint8Array(readFileSync(`config/demo-documents/insurance-2026-01-${type}.pdf`)),useSystemFonts:true});
  try{const pages=await readAllPdfPages(await task.promise,OPS),parsed=parseIdentityLayout(pages);assert.equal(parsed.people.length,12);assert.equal(parsed.people.some(p=>'source'in p),false);assert.equal(parsed.unidentifiedRows,0);}finally{await task.destroy();}
 }
});
