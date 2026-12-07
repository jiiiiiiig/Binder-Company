import { readAllPdfPages } from './pdf-geometry.ts';
import { detectInsuranceType,parseInsuranceLayout,insuranceContentPages,isImageInsurancePage, type ParsedInsurance } from './pdf-layout.ts';
import { insuranceLabels, type InsuranceNotice, type InsuranceType } from './insurance.ts';
import {confirmImagePension,type ImagePensionDraft} from './pension-image';
import {confirmFlexibleInsurance,healthLayoutDraft,needsFlexibleReview,readFlexibleInsurance,type FlexibleDraft} from './pdf-flexible';
import { buildRedactionPlan } from './evidence.ts';
import { buildTableEvidencePlan, paintTableEvidence } from './pdf-evidence-table.ts';
import {insuranceNameMapping,type InsuranceNameLink} from './name-links';
import {verifyEmptyPdfBody,verifyEmptyPdfPage} from './pdf-blank-render';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {loadPdfTool} from './pdf-tool';
export {matchSavedOriginal} from './original-match';
export class BlankInsurancePdf extends Error {
  constructor() { super('PDF에 읽을 내용이 없습니다.'); }
}

export type LocalOriginal = {hash:string;bytes:Uint8Array;parsed:ParsedInsurance;mapping:Record<string,string>};
/** Memory only. Do not put PDFs in localStorage, IndexedDB, payloads or error logs. */
export class OriginalSession {
  private files=new Map<string,LocalOriginal>();
  put(file:LocalOriginal){this.files.set(file.hash,file);}
  get(hash:string){return this.files.get(hash);}
  hashes(){return [...this.files.keys()];}
  clear(){for(const file of this.files.values())file.bytes.fill(0);this.files.clear();}
}
async function pdfLibrary(){
  const pdf=await loadPdfTool(()=>import('pdfjs-dist'));
  pdf.GlobalWorkerOptions.workerSrc=pdfWorkerUrl;
  return pdf;
}
export async function readOriginal(file:File,type:InsuranceType|'auto',employees:{id:string;name:string}[],nameLinks:InsuranceNameLink[]=[],reviewImage?:(draft:ImagePensionDraft)=>Promise<ParsedInsurance>,signal?:AbortSignal,reviewFlexible?:(draft:FlexibleDraft)=>Promise<ParsedInsurance>):Promise<LocalOriginal>{
  if(file.size>30*1024*1024)throw new Error('PDF 한 개는 30MB 이하로 선택해주세요.');
  const bytes=new Uint8Array(await file.arrayBuffer());
  if(new TextDecoder().decode(bytes.slice(0,5))!=='%PDF-')throw new Error('PDF 파일을 선택해주세요.');
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
  let lib:Awaited<ReturnType<typeof pdfLibrary>>;
  try{lib=await pdfLibrary();}catch(error){bytes.fill(0);throw error;}
  const task=lib.getDocument({data:bytes.slice(),useSystemFonts:true,enableXfa:false,stopAtErrors:true});
  const abort=()=>{void task.destroy().catch(()=>{});};signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
  try{
    const pdf=await task.promise,pages=await readAllPdfPages(pdf,lib.OPS,(page,layout)=>verifyEmptyPdfBody(page,layout,()=>document.createElement('canvas'),lib.AnnotationMode.ENABLE),(page,layout)=>verifyEmptyPdfPage(page,layout,()=>document.createElement('canvas'),lib.AnnotationMode.ENABLE));
    const contentPages=insuranceContentPages(pages);
    if(!contentPages.length)throw new BlankInsurancePdf();
    let parsed:ParsedInsurance|undefined;
    const anyImage=contentPages.some(isImageInsurancePage);
    if(!anyImage){
      try{
        parsed=parseInsuranceLayout(pages,type==='auto'?detectInsuranceType(pages):type,true,{reviewIncompleteHealth:true});
        // The older health format can include appendix pages. If it omitted a different
        // employee table, let the alternate reader account for all the staff pages.
        if(parsed.type==='health'&&contentPages.some(page=>!parsed!.people.some(person=>person.fragments.some(fragment=>pages[fragment.page]===page))
          &&page.text.some(token=>/^(가입자성명|가입자명|근로자성명|근로자명|직원명|이름|피보험자성명|피보험자명)$/.test(token.text.replace(/\s/g,'')))))parsed=undefined;
      }catch{ /* Try the alternate table structure before rejecting the file. */ }
    }else if((type==='pension'||type==='auto')&&contentPages.every(isImageInsurancePage)){
      const {readImagePensionPages}=await import('./pdf-image-browser');
      let draft:ImagePensionDraft|undefined;
      try{draft=await readImagePensionPages(pdf,pages,signal);}catch{ /* Other scanned tables use the same local OCR assets. */ }
      if(draft){
        if(signal?.aborted)throw new Error('이미지 인식을 중단했습니다.');
        if(draft.rows.some(row=>row.uncertain)){
          if(!reviewImage)throw new Error('보험내역 업로드에서 표시된 이름과 금액을 확인해주세요.');
          parsed=await reviewImage(draft);
        }else parsed=confirmImagePension(draft,draft.rows,true);
      }
    }
    if(!parsed){
      if(signal?.aborted)throw new Error('PDF 읽기를 중단했습니다.');
      const {readFlexibleImages,addFlexiblePreviews}=await import('./pdf-flexible-browser');
      let draft:FlexibleDraft|undefined;
      if(!anyImage){
        try{draft=readFlexibleInsurance(pages,type);}catch(failure){if(!contentPages.some(page=>page.hasNonTextPaint))throw failure;}
      }
      draft??=await readFlexibleImages(pdf,pages,type,lib.AnnotationMode.DISABLE,signal);
      if(draft.month===null||draft.rows.some(needsFlexibleReview)){
        if(!reviewFlexible)throw new Error('보험내역 업로드에서 표시된 이름과 금액을 확인해주세요.');
        await addFlexiblePreviews(pdf,draft,lib.AnnotationMode.DISABLE,signal);
        parsed=await reviewFlexible(draft);
      }else parsed=confirmFlexibleInsurance(draft);
    }
    if(parsed.pendingHealthRows?.length||parsed.type==='health'&&parsed.people.some(person=>person.uncertainFields?.length)){
      if(!reviewFlexible)throw new Error('건강·요양 일부가 읽히지 않았습니다. 보험내역 업로드의 확인창에서 해당 행을 확인해주세요.');
      const draft=healthLayoutDraft(parsed),{addFlexiblePreviews}=await import('./pdf-flexible-browser');
      await addFlexiblePreviews(pdf,draft,lib.AnnotationMode.DISABLE,signal);parsed=await reviewFlexible(draft);
    }
    if(signal?.aborted)throw new Error('PDF 읽기를 중단했습니다.');const mapping=insuranceNameMapping(parsed.people,employees,nameLinks);
    return {hash,bytes,parsed,mapping};
  }catch(error){bytes.fill(0);throw error;}finally{signal?.removeEventListener('abort',abort);await task.destroy();}
}
export function noticeFromOriginal(original:LocalOriginal,employees:{id:string;name:string}[],version:number):InsuranceNotice{
  if(original.parsed.people.some(p=>!original.mapping[p.key]))throw new Error('모든 직원 행을 연결하거나 대상 없음으로 확인해주세요.');
  const entries=original.parsed.people.filter(p=>original.mapping[p.key]!=='excluded').map(p=>{
    const employee=employees.find(e=>e.id===original.mapping[p.key]);if(!employee)throw new Error('현재 직원 목록과 연결이 맞지 않습니다.');
    return {employeeId:employee.id,employeeName:employee.name,sourceRow:p.key,source:p.source};
  });
  if(!entries.length||new Set(entries.map(e=>e.employeeId)).size!==entries.length)throw new Error('직원 연결이 없거나 중복입니다.');
  return {id:crypto.randomUUID(),version,month:original.parsed.month,type:original.parsed.type,entries,uploadedAt:new Date().toISOString(),sourceHash:original.hash};
}
export async function maskedPdf(original:LocalOriginal,participantIds:string[],allowExemptOnly=false):Promise<Uint8Array>{
  if(original.parsed.redactionVerified===false)throw new Error('직원 행의 경계를 확인한 원본을 연결해주세요.');
  const rows=original.parsed.people.flatMap(row=>row.fragments.map(fragment=>({...fragment,employeeId:original.mapping[row.key]&&original.mapping[row.key]!=='excluded'?original.mapping[row.key]:`excluded-${row.key}`})));
  const { pages, evidenceTables, month, type } = original.parsed;
  const plan = evidenceTables
    ? buildTableEvidencePlan(pages, rows, evidenceTables, participantIds, allowExemptOnly)
    : buildRedactionPlan(pages, rows, participantIds, allowExemptOnly).filter(page => !page.remove);
  const lib=await pdfLibrary(),{PDFDocument}=await loadPdfTool(()=>import('pdf-lib'));
  const task=lib.getDocument({data:original.bytes.slice(),useSystemFonts:true,enableXfa:false,stopAtErrors:true});
  try{
    const input=await task.promise,output=await PDFDocument.create();
    if (input.numPages !== pages.length) throw new Error('원본 페이지 수를 확인해주세요.');
    output.setCreator('BINDER');output.setProducer('BINDER / image-only redaction');
    for(const pagePlan of plan){
      const page=await input.getPage(pagePlan.page+1),base=page.getViewport({scale:1});
      const expected = pages[pagePlan.page];
      if (Math.abs(base.width - expected.width) > .01 || Math.abs(base.height - expected.height) > .01) throw new Error('원본 페이지 크기를 확인해주세요.');
      const tableMode = 'rows' in pagePlan;
      // Render one page at a time, cap memory on mobile without lowering below 144dpi.
      const scale=Math.min(3,Math.sqrt(16_000_000/(base.width*(base.height+(tableMode?34:0)))));
      if(scale<2)throw new Error('이 PDF 페이지는 너무 커서 안전하게 처리할 수 없습니다.');
      const viewport=page.getViewport({scale}),canvas=document.createElement('canvas');
      canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
      const context=canvas.getContext('2d',{alpha:false});if(!context)throw new Error('브라우저에서 PDF 이미지를 만들 수 없습니다.');
      let exportCanvas = canvas;
      try{
        if (!tableMode || pagePlan.rows.length) {
          await page.render({canvas,canvasContext:context,viewport,annotationMode:lib.AnnotationMode.DISABLE}).promise;
        }
        if (tableMode) {
          exportCanvas = document.createElement('canvas');
          const caption = `${month} · ${insuranceLabels[type]} 고지내역${pagePlan.rows.length ? '' : ' · 참여 대상 없음'}`;
          paintTableEvidence(canvas, exportCanvas, pagePlan, scale, caption);
        } else {
          context.fillStyle='#fff';
          for(const mask of pagePlan.masks)context.fillRect(Math.floor(mask.x*scale),Math.floor(mask.y*scale),Math.ceil(mask.width*scale),Math.ceil(mask.height*scale)+1);
        }
        const blob=await new Promise<Blob>((resolve,reject)=>exportCanvas.toBlob(b=>b?resolve(b):reject(new Error('PDF 이미지 생성 실패')),'image/png'));
        const image=await output.embedPng(await blob.arrayBuffer());
        const height = tableMode ? exportCanvas.height / scale : base.height;
        output.addPage([base.width,height]).drawImage(image,{x:0,y:0,width:base.width,height});
      }finally{canvas.width=canvas.height=0;exportCanvas.width=exportCanvas.height=0;page.cleanup();}
    }
    return await output.save();
  }finally{await task.destroy();}
}
export function downloadBytes(bytes:Uint8Array,name:string,mime:string){
  const url=URL.createObjectURL(new Blob([bytes.slice().buffer],{type:mime})),a=document.createElement('a');
  a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
