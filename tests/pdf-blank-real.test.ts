import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { PDFDocument,PDFString,rgb,StandardFonts } from 'pdf-lib';
import { AnnotationMode,getDocument,OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { verifyEmptyPdfBody,verifyEmptyPdfPage } from '../app/hr/pdf-blank-render.ts';
import { readAllPdfPages } from '../app/hr/pdf-geometry.ts';
import { parseInsuranceLayout } from '../app/hr/pdf-layout.ts';
const {createCanvas}=createRequire(import.meta.resolve('pdfjs-dist/legacy/build/pdf.mjs'))('@napi-rs/canvas');
const canvas=()=>createCanvas(1,1) as HTMLCanvasElement;
async function layouts(bytes:Uint8Array){const task=getDocument({data:bytes,useSystemFonts:true});try{return await readAllPdfPages(await task.promise,OPS,(p,l)=>verifyEmptyPdfBody(p,l,canvas,AnnotationMode.ENABLE),(p,l)=>verifyEmptyPdfPage(p,l,canvas,AnnotationMode.ENABLE));}finally{await task.destroy();}}
async function source(){return PDFDocument.load(readFileSync('config/demo-documents/insurance-2026-01-pension.pdf'));}
async function whiteImage(doc:PDFDocument,ink=false){const c=createCanvas(600,800),ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,600,800);if(ink){ctx.fillStyle='rgb(254,254,254)';ctx.fillRect(300,400,1,1);}const image=await doc.embedPng(c.toBuffer('image/png'));const page=doc.addPage([600,800]);page.drawImage(image,{x:0,y:0,width:600,height:800});}
test('real PDFs: leading, middle and trailing blank image/vector pages are skipped without moving staff fragments',async()=>{
 const input=await source(),out=await PDFDocument.create(),[first,second]=await out.copyPages(input,[0,1]);out.addPage([600,800]);out.addPage(first);await whiteImage(out);out.addPage(second);const last=out.addPage([600,800]);last.drawRectangle({x:0,y:0,width:600,height:800,color:rgb(1,1,1)});
 const pages=await layouts(await out.save()),parsed=parseInsuranceLayout(pages,'pension');assert.equal(pages.length,5);assert.equal(pages[2].pageVerifiedEmpty,true);assert.equal(pages[4].pageVerifiedEmpty,true);assert.deepEqual(parsed.people.map(p=>p.fragments[0].page),[1,3]);assert.equal(parsed.people.length,2);
});
test('real PDFs: alternate print footers work without a matching example or lost zeros',async()=>{
 for(const label of [(n:number)=>`Page ${n} of 2`,(n:number)=>String(n)]){const out=await PDFDocument.create(),[first]=await out.copyPages(await source(),[0]);out.addPage(first);const font=await out.embedFont(StandardFonts.Helvetica);first.drawText(label(1),{x:500,y:14,size:9,font});const blank=out.addPage([600,800]);blank.drawRectangle({x:0,y:0,width:600,height:800,color:rgb(1,1,1)});blank.drawText(label(2),{x:500,y:14,size:9,font});blank.node.addAnnot(out.context.register(out.context.obj({Type:'Annot',Subtype:'Link',Rect:[495,10,590,28],Border:[0,0,0],A:{Type:'Action',S:'URI',URI:PDFString.of('https://example.invalid')}})));const pages=await layouts(await out.save());assert.equal(pages[1].bodyVerifiedEmpty,true);assert.equal(parseInsuranceLayout(pages,'pension').people.length,1);}
});
test('real PDFs: an unrecognized scanned page with a faint body pixel is retained and blocks partial registration',async()=>{
 const out=await PDFDocument.create(),[first]=await out.copyPages(await source(),[0]);out.addPage(first);await whiteImage(out,true);const pages=await layouts(await out.save());assert.equal(pages[1].pageVerifiedEmpty,false);assert.throws(()=>parseInsuranceLayout(pages,'pension'),/2페이지/);
});
