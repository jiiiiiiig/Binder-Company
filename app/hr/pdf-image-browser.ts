import type { PDFPageProxy } from "pdfjs-dist";
import { createOcrWorker } from './ocr-worker.ts';
import { insuranceContentPages,isBlankInsurancePage,isImageInsurancePage,type PdfLayoutPage } from './pdf-layout.ts';
import { readPensionImage,type ImagePensionDraft,type PensionImageContext } from './pension-image.ts';

const IMAGE_DOCUMENT_TIMEOUT_MS=180000;
/** Document pixels/recognized text stay in this tab. Only pinned public OCR assets are downloaded. */
export async function readImagePensionPages(pdf:{numPages:number;getPage:(n:number)=>Promise<PDFPageProxy>},layouts:PdfLayoutPage[],signal?:AbortSignal):Promise<ImagePensionDraft>{
 const contentPages=insuranceContentPages(layouts),reference=contentPages[0];
 if(layouts.length!==pdf.numPages||!reference||contentPages.some(page=>!isImageInsurancePage(page)))throw new Error('글자와 이미지가 섞인 문서는 임의로 인식하지 않습니다. 보험별 원본 PDF를 선택해주세요.');
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),IMAGE_DOCUMENT_TIMEOUT_MS);
 const abort=()=>controller.abort();signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)controller.abort();
 let korean:ReturnType<typeof createOcrWorker>|undefined,numbers:ReturnType<typeof createOcrWorker>|undefined;
 const draft:ImagePensionDraft={month:'',pages:layouts.map(page=>({...page,text:[...page.text],lines:[...page.lines]})),columns:layouts.map(()=>[]),rows:[],blankPages:[]};
 try{
  korean=createOcrWorker(location.origin,controller.signal);numbers=createOcrWorker(location.origin,controller.signal);
  await korean.initialize('kor');await numbers.initialize('eng');let previous:PensionImageContext|undefined;
  for(let index=1;index<=pdf.numPages;index++){
   if(controller.signal.aborted)throw new Error('이미지 인식 시간이 길어 중단했습니다. 파일을 나누어 선택해주세요.');
   if(isBlankInsurancePage(layouts[index-1],reference)){draft.blankPages!.push(index-1);continue;}
   const page=await pdf.getPage(index),scale=3,viewport=page.getViewport({scale}),canvas=document.createElement('canvas');let bytes:Uint8Array|undefined;
   canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
   try{
    if(canvas.width*canvas.height>16_000_000)throw new Error('이미지 페이지가 너무 커서 안전하게 읽을 수 없습니다.');
    const context=canvas.getContext('2d',{alpha:false,willReadFrequently:true});if(!context)throw new Error('이 브라우저에서 이미지 문서를 읽을 수 없습니다.');
    await page.render({canvas,canvasContext:context,viewport}).promise;
    const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error('이미지를 읽지 못했습니다.')),'image/png'));
    bytes=new Uint8Array(await blob.arrayBuffer());
    const result=await readPensionImage({image:context.getImageData(0,0,canvas.width,canvas.height),scale,previous,read:async(rect,mode)=>{
     if(controller.signal.aborted)throw new Error('이미지 인식을 중단했습니다.');
     return (mode==='number'?numbers!:korean!).read(bytes!,{left:Math.ceil(rect.left*scale),top:Math.ceil(rect.top*scale),width:Math.floor((rect.right-rect.left)*scale),height:Math.floor((rect.bottom-rect.top)*scale)},mode);
    }});previous=result.context;draft.month=result.context.month;draft.pages[index-1]={...layouts[index-1],...result.page};draft.columns[index-1]=result.context.columns;
    for(const row of result.rows){const preview=document.createElement('canvas');preview.width=canvas.width;preview.height=Math.ceil((row.bottom-row.top)*scale);try{preview.getContext('2d')!.drawImage(canvas,0,Math.floor(row.top*scale),canvas.width,preview.height,0,0,preview.width,preview.height);draft.rows.push({...row,page:index-1,preview:preview.toDataURL('image/png')});}finally{preview.width=preview.height=0;}}
   }finally{bytes?.fill(0);canvas.width=canvas.height=0;page.cleanup();}
  }return draft;
 }catch{throw new Error('이미지 연금 문서의 이름·금액을 확인하지 못했습니다. 더 선명한 원본을 선택해주세요.');}
 finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);controller.abort();korean?.close();numbers?.close();}
}
