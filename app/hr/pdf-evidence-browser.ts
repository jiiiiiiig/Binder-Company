import type { PDFPageProxy } from "pdfjs-dist";
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { EvidenceOriginal } from './evidence-session';
import type { InsuranceType } from './insurance.ts';
import { insuranceNameMapping,type InsuranceNameLink } from './name-links.ts';
import { verifyEmptyPdfBody,verifyEmptyPdfPage } from './pdf-blank-render';
import { detectEvidenceMetadata } from './pdf-evidence-metadata';
import { readAllPdfPages } from './pdf-geometry.ts';
import { evidenceNameHeader,findIdentityTable,joinTableRules,paintIdentityEvidence,selectedEvidenceBands } from './pdf-identity-layout.ts';
import { prepareIdentityLayout } from './pdf-identity-routing.ts';
import type { PdfLayoutPage,PdfText } from './pdf-layout.ts';
import { loadPdfTool } from './pdf-tool';
export { EvidenceSession,type EvidenceOriginal } from './evidence-session';

async function library(){const lib=await loadPdfTool(()=>import('pdfjs-dist'));lib.GlobalWorkerOptions.workerSrc=pdfWorkerUrl;return lib;}
type Rectangle={left:number;right:number;top:number;bottom:number};
const unique=(v:number[])=>v.sort((a,b)=>a-b).filter((n,i,a)=>!i||n-a[i-1]>1.5);

/** Scans: recognize header cells, then only the name column. No full-page or amount OCR. */
async function scanIdentityPage(pdf:{getPage:(page:number)=>Promise<PDFPageProxy>},index:number,layout:PdfLayoutPage,annotationMode:number,signal?:AbortSignal):Promise<PdfLayoutPage>{
 const {rasterTableLines}=await import('./pdf-raster-grid');const {createOcrWorker}=await import('./ocr-worker');
 const page=await pdf.getPage(index+1),base=page.getViewport({scale:1}),scale=Math.min(3,Math.sqrt(15_000_000/(base.width*base.height))),canvas=document.createElement('canvas');
 if(scale<1.8)throw new Error('PDF 페이지가 너무 커서 안전하게 마스킹할 수 없습니다.');
 const viewport=page.getViewport({scale});canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
 const abort=new AbortController(),cancel=()=>abort.abort(),timeout=setTimeout(cancel,180000);signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)cancel();
 let worker:ReturnType<typeof createOcrWorker>|undefined;
 try{
  const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true});if(!ctx)throw new Error('PDF 이미지를 읽을 수 없습니다.');
  await page.render({canvas,canvasContext:ctx,viewport,annotationMode,background:'#fff'}).promise;
  const lines=joinTableRules(rasterTableLines(ctx.getImageData(0,0,canvas.width,canvas.height),scale)),words:PdfText[]=[];
  const horizontal=lines.filter(l=>Math.abs(l.y1-l.y2)<.8&&Math.abs(l.x2-l.x1)>base.width*.35),edges=unique(horizontal.map(l=>l.y1));
  // The first ruled multi-column band is the header; never search body cells by OCR.
  let header:{top:number;bottom:number;columns:number[]}|undefined;
  for(let i=0;i<edges.length-1;i++){
   const top=edges[i],bottom=edges[i+1],middle=(top+bottom)/2;
   if(top>base.height*.65||bottom-top<9||bottom-top>85)continue;
   const columns=unique(lines.filter(l=>Math.abs(l.x1-l.x2)<.8&&Math.min(l.y1,l.y2)<=middle&&Math.max(l.y1,l.y2)>=middle).map(l=>l.x1));
   if(columns.length>=5){header={top,bottom,columns};break;}
  }
  if(!header)throw new Error('스캔 PDF의 표 경계를 찾지 못했습니다.');
  worker=createOcrWorker(location.origin,abort.signal);await worker.initialize('kor+eng');
  const read=async(box:Rectangle)=>{
   if(abort.signal.aborted)throw new Error('PDF 마스킹 준비를 중단했습니다.');
   const crop=document.createElement('canvas');crop.width=Math.floor((box.right-box.left)*scale);crop.height=Math.floor((box.bottom-box.top)*scale);
   let bytes:Uint8Array|undefined;
   try{if(crop.width<2||crop.height<2)throw new Error('PDF 이름 칸을 확인해주세요.');
    crop.getContext('2d')!.drawImage(canvas,box.left*scale,box.top*scale,crop.width,crop.height,0,0,crop.width,crop.height);
    const blob=await new Promise<Blob>((resolve,reject)=>crop.toBlob(b=>b?resolve(b):reject(new Error('PDF 이름 칸을 읽을 수 없습니다.')),'image/png'));
    bytes=new Uint8Array(await blob.arrayBuffer());return await worker!.read(bytes,{left:0,top:0,width:crop.width,height:crop.height},'text');
   }finally{bytes?.fill(0);crop.width=crop.height=0;}
  };
  for(let i=0;i<header.columns.length-1;i++){
   const left=header.columns[i],right=header.columns[i+1],result=await read({left:left+1.8,right:right-1.8,top:header.top+1.8,bottom:header.bottom-1.8});
   if(evidenceNameHeader(result.text))words.push({text:'성명',x:left+2,y:(header.top+header.bottom)/2-4,width:right-left-4,height:8});
  }
  let result={...layout,lines,text:words,recognition:'image' as const};const table=findIdentityTable(result);
  if(!table)throw new Error('스캔 PDF의 직원 이름 열을 확인하지 못했습니다.');
  for(let i=0;i<table.edges.length-1;i++){
   const top=table.edges[i],bottom=table.edges[i+1];if(bottom-top<5)continue;
   const value=await read({left:table.nameLeft+1.8,right:table.nameRight-1.8,top:top+1.8,bottom:bottom-1.8});
   if(value.text.trim())words.push({text:value.text,x:table.nameLeft+2,y:(top+bottom)/2-4,width:table.nameRight-table.nameLeft-4,height:8,confidence:value.confidence});
   else {
    // OCR silence is not proof of an empty identity cell. Printed identity ink
    // prevents attaching an unreadable new person to the previous page's person.
    const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);let ink=false;
    for(let c=0;c<table.columns.length-1&&table.columns[c]<table.nameRight;c++){
     for(let y=Math.ceil((top+2.5)*scale);y<Math.floor((bottom-2.5)*scale)&&!ink;y++)for(let x=Math.ceil((table.columns[c]+2.5)*scale);x<Math.floor((Math.min(table.columns[c+1],table.nameRight)-2.5)*scale);x++){
      const p=(y*canvas.width+x)*4;if(pixels.data[p]+pixels.data[p+1]+pixels.data[p+2]<480){ink=true;break;}
     }
    }
    if(ink)words.push({text:'?',x:table.nameLeft+2,y:(top+bottom)/2-4,width:table.nameRight-table.nameLeft-4,height:8,confidence:0});
   }
  }
  result={...result,text:words};return result;
 }finally{clearTimeout(timeout);signal?.removeEventListener('abort',cancel);abort.abort();worker?.close();canvas.width=canvas.height=0;page.cleanup();}
}

export async function readEvidenceOriginal(file:File,month:string,type:InsuranceType,signal?:AbortSignal):Promise<EvidenceOriginal>{
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw new Error('PDF에 해당하는 월을 선택해주세요.');
 const prepared=await prepareEvidenceOriginal(file,signal);return {hash:prepared.hash,bytes:prepared.bytes,layout:prepared.layout,month,type};
}
/** Prepare a PDF once; missing billing metadata is confirmed separately, never via amount review. */
export async function prepareEvidenceOriginal(file:File,signal?:AbortSignal){
 if(file.size>30*1024*1024)throw new Error('PDF 한 개는 30MB 이하로 선택해주세요.');
 const bytes=new Uint8Array(await file.arrayBuffer());let task:import("pdfjs-dist").PDFDocumentLoadingTask|undefined;
 try{
  if(new TextDecoder().decode(bytes.slice(0,5))!=='%PDF-')throw new Error('마스킹할 PDF를 선택해주세요.');
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join(''),lib=await library();
  task=lib.getDocument({data:bytes.slice(),useSystemFonts:true,enableXfa:false,stopAtErrors:true});
  const cancel=()=>{void task!.destroy().catch(()=>{});};signal?.addEventListener('abort',cancel,{once:true});
  try{if(signal?.aborted)throw new Error('PDF 마스킹 준비를 중단했습니다.');
   const pdf=await task.promise,pages=await readAllPdfPages(pdf,lib.OPS,(p,l)=>verifyEmptyPdfBody(p,l,()=>document.createElement('canvas'),lib.AnnotationMode.ENABLE),(p,l)=>verifyEmptyPdfPage(p,l,()=>document.createElement('canvas'),lib.AnnotationMode.ENABLE));
   const layout=await prepareIdentityLayout(pages,(i,page)=>scanIdentityPage(pdf,i,page,lib.AnnotationMode.DISABLE,signal),signal),metadata=detectEvidenceMetadata(pages,file.name);return {hash,bytes,layout,metadata};
  }finally{signal?.removeEventListener('abort',cancel);}
 }catch{bytes.fill(0);throw new Error(signal?.aborted?'PDF 마스킹 준비를 중단했습니다.':'직원 이름 열과 표 경계를 확인하지 못했습니다. 보험 금액과 기존 자료는 변경하지 않았습니다.');}
 finally{await task?.destroy();}
}

export function evidenceMapping(original:EvidenceOriginal,employees:{id:string;name:string}[],links:InsuranceNameLink[]){return insuranceNameMapping(original.layout.people,employees,links);}

/** New raster-only PDF: never copies source text, attachments, annotations or metadata. */
export async function maskEvidenceOriginal(original:EvidenceOriginal,mapping:Record<string,string>,participantIds:string[]):Promise<Uint8Array>{
 const bands=selectedEvidenceBands(original.layout,mapping,participantIds);
 if(!bands.length)throw new Error('이 PDF에서 해당 월 참여인력의 연결된 이름을 찾지 못했습니다. 문서 이름 연결을 확인해주세요.');
 const lib=await library(),{PDFDocument}=await loadPdfTool(()=>import('pdf-lib')),task=lib.getDocument({data:original.bytes.slice(),useSystemFonts:true,enableXfa:false,stopAtErrors:true});
 try{
  const pdf=await task.promise,output=await PDFDocument.create();if(pdf.numPages!==original.layout.pages.length)throw new Error('PDF 페이지 수가 변경됐습니다.');
  output.setCreator('BINDER');output.setProducer('BINDER / image-only redaction');
  for(const index of [...new Set(bands.map(b=>b.page))].sort((a,b)=>a-b)){
   const page=await pdf.getPage(index+1),base=page.getViewport({scale:1}),expected=original.layout.pages[index],scale=Math.min(3,Math.sqrt(15_000_000/(base.width*base.height)));
   if(Math.abs(base.width-expected.width)>.01||Math.abs(base.height-expected.height)>.01||scale<1.8)throw new Error('PDF 페이지 크기를 확인해주세요.');
   const viewport=page.getViewport({scale}),source=document.createElement('canvas'),target=document.createElement('canvas');source.width=Math.ceil(viewport.width);source.height=Math.ceil(viewport.height);
   try{
    const ctx=source.getContext('2d',{alpha:false});if(!ctx)throw new Error('PDF 마스킹 이미지를 만들 수 없습니다.');
    await page.render({canvas:source,canvasContext:ctx,viewport,annotationMode:lib.AnnotationMode.DISABLE,background:'#fff'}).promise;
    const table=original.layout.tables[index],header=table&&table.edges[0]>table.top+4?{page:index,top:table.top,bottom:table.edges[0],left:table.left,right:table.right}:null;
    paintIdentityEvidence(source,target,[...(header?[header]:[]),...bands.filter(b=>b.page===index)],scale);
    const blob=await new Promise<Blob>((resolve,reject)=>target.toBlob(b=>b?resolve(b):reject(new Error('PDF 마스킹을 완료하지 못했습니다.')),'image/png'));
    const png=await output.embedPng(await blob.arrayBuffer());output.addPage([base.width,base.height]).drawImage(png,{x:0,y:0,width:base.width,height:base.height});
   }finally{source.width=source.height=target.width=target.height=0;page.cleanup();}
  }
  return await output.save();
 }finally{await task.destroy();}
}
