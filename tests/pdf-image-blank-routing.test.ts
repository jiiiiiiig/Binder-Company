import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { buildRedactionPlan } from '../app/hr/evidence.ts';
import { insuranceContentPages,isBlankInsurancePage,isImageInsurancePage,type PdfLayoutPage } from '../app/hr/pdf-layout.ts';
import { confirmImagePension } from '../app/hr/pension-image.ts';
const source=readFileSync(new URL('../app/hr/pdf-image-browser.ts',import.meta.url),'utf8'),ast=ts.createSourceFile('reader.ts',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TS),reader=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='readImagePensionPages');assert.ok(reader);
const executable=ts.transpileModule(reader.getText(ast)+';readImagePensionPages(pdf,layouts);',{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const empty:PdfLayoutPage={width:600,height:800,text:[],lines:[],hasNonTextPaint:true,pageVerifiedEmpty:true};
const image=(number:number):PdfLayoutPage=>({width:600,height:800,hasNonTextPaint:true,text:[{text:`Page ${number} of 5`,x:500,y:778,width:70,height:10}],lines:[],pageNumber:number,pageCount:5});
function recognized(name:string):PdfLayoutPage{void name;const token=(text:string,x:number,y:number,width=45)=>({text,x,y,width,height:10});return {width:600,height:800,recognition:'image',hasNonTextPaint:true,text:[token('2024년03월 국민연금보험료결정내역서',30,35,450),token('성명',70,120),token('연금보험료(원)',310,120,65),token('본인기여금(원)',390,120,70),token('사용자부담금(원)',480,120,80)],lines:[...[30,60,110,200,290,380,470,570].map(x=>({x1:x,y1:110,x2:x,y2:190})),...[110,145,190].map(y=>({x1:30,y1:y,x2:570,y2:y}))]};}
async function read(layouts:PdfLayoutPage[]){const visited:number[]=[],ocr:number[]=[],closed:number[]=[],pdf={numPages:layouts.length,getPage:async(n:number)=>{visited.push(n);return {getViewport:()=>({width:600,height:800}),render:()=>({promise:Promise.resolve()}),cleanup:()=>{}};}};let worker=0;
 const context={exports:{},pdf,layouts,insuranceContentPages,isBlankInsurancePage,isImageInsurancePage,AbortController,Blob,Uint8Array,setTimeout,clearTimeout,IMAGE_DOCUMENT_TIMEOUT_MS:180000,location:{origin:'https://example.invalid'},document:{createElement:()=>({width:0,height:0,getContext:()=>({getImageData:()=>({data:new Uint8ClampedArray(),width:600,height:800}),drawImage:()=>{}}),toBlob:(cb:(blob:Blob)=>void)=>cb(new Blob(['example-pixels'])),toDataURL:()=>''})},createOcrWorker:()=>{const id=worker++;return {initialize:async()=>{},read:async()=>({text:'',confidence:100}),close:()=>closed.push(id)};},readPensionImage:async(input:{previous?:{nextSequence:number}})=>{const n=visited.at(-1)!;ocr.push(n);if(isBlankInsurancePage(layouts[n-1],layouts[1]))throw new Error('A verified blank must never reach OCR');const sequence=input.previous?.nextSequence??1;return {page:recognized(sequence===1?'예시가':'예시나'),context:{month:'2024-03',columns:[30,60,110,200,290,380,470,570].map(x=>x/600),nextSequence:sequence+1},rows:[{key:`row-${sequence}`,name:sequence===1?'예시가':'예시나',top:145,bottom:190,total:0,employee:0,employer:0,uncertain:false}]};}};
 const draft=await new vm.Script(executable).runInNewContext(context);return {draft,visited,ocr,closed};}
test('image OCR ignores verified blank pages and print-only trailing pages; review/redaction retain original page numbers',async()=>{
 const trailing={...image(5),bodyVerifiedEmpty:true};const {draft,visited,ocr,closed}=await read([empty,image(2),empty,image(4),trailing]);assert.deepEqual(visited,[2,4]);assert.deepEqual(ocr,[2,4]);assert.equal(closed.length,2);assert.equal(draft.pages.length,5);assert.equal(draft.columns[0].length,0);
 const parsed=confirmImagePension(draft,draft.rows,true);assert.deepEqual(parsed.people.map(p=>p.fragments[0].page),[1,3]);const plan=buildRedactionPlan(parsed.pages,parsed.people.flatMap(p=>p.fragments.map(f=>({...f,employeeId:p.key}))),parsed.people.map(p=>p.key));assert.deepEqual(Array.from(plan,p=>p.remove),[true,false,true,false,true]);
 assert.throws(()=>confirmImagePension({...draft,blankPages:[]},draft.rows,true),'unmarked missing OCR pages cannot silently disappear');
});
test('all-blank documents and a real extracted body mixed with image pages do not become empty OCR drafts',async()=>{
 await assert.rejects(read([empty,empty]));await assert.rejects(read([image(1),{...image(2),text:[{text:'내용',x:40,y:300,width:60,height:10}]}]));
});
