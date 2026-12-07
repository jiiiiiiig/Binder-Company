import type { OcrCell } from './pension-image.ts';

export const OCR_JOB_TIMEOUT_MS=60000;
export function ocrAssetPaths(origin:string){
 const base=new URL(origin);if(!['https:','http:'].includes(base.protocol)||base.origin!==origin||base.username||base.password)throw new Error('문자 인식 환경을 확인하지 못했습니다.');
 return {worker:new URL('/ocr/v7/worker.min.js',base).href,core:new URL('/ocr/v7/core',base).href,languages:new URL('/ocr/v7/lang',base).href};
}
type OcrReply={text?:string;confidence:number;tsv?:string};
type OcrPacket={jobId:string;status:string;data:OcrReply};
type WorkerPort={postMessage:(value:unknown)=>void;terminate:()=>void;addEventListener:(type:string,listener:(event:Event)=>void)=>void;removeEventListener:(type:string,listener:(event:Event)=>void)=>void};
const message='이미지 문자 인식을 완료하지 못했습니다. 잠시 후 다시 시도해주세요.';
/** Own the pinned v7 worker directly: initialization errors/timeouts must terminate it before any document is sent. */
export function createOcrWorker(origin:string,signal:AbortSignal,factory:(url:string)=>WorkerPort=url=>new Worker(url)){
 const paths=ocrAssetPaths(origin),worker=factory(paths.worker),pending=new Map<string,{resolve:(data:OcrReply)=>void;reject:(error:Error)=>void;timer:ReturnType<typeof setTimeout>}>();
 let closed=false,initialized=false,sequence=0;
 const close=()=>{if(closed)return;closed=true;worker.terminate();worker.removeEventListener('message',receive);worker.removeEventListener('error',failed);signal.removeEventListener('abort',close);for(const job of pending.values()){clearTimeout(job.timer);job.reject(new Error(message));}pending.clear();};
 const failed=()=>close();
 const receive=(event:Event)=>{const packet=(event as MessageEvent<OcrPacket>).data,job=pending.get(packet?.jobId);if(!job||packet.status==='progress')return;clearTimeout(job.timer);pending.delete(packet.jobId);if(packet.status==='resolve')job.resolve(packet.data);else{job.reject(new Error(message));close();}};
 worker.addEventListener('message',receive);worker.addEventListener('error',failed);signal.addEventListener('abort',close,{once:true});if(signal.aborted)close();
 const run=(action:string,payload:unknown):Promise<OcrReply>=>new Promise((resolve,reject)=>{
  if(closed){reject(new Error(message));return;}const jobId='ocr-'+(++sequence),timer=setTimeout(close,OCR_JOB_TIMEOUT_MS);pending.set(jobId,{resolve,reject,timer});
  try{worker.postMessage({workerId:'binder-ocr',jobId,action,payload});}catch{close();}
 });
 return {
  close,
  async initialize(language:'kor'|'eng'|'kor+eng'){
   if(!['kor','eng','kor+eng'].includes(language))throw new Error(message);
   const languages=language.split('+');
   await run('load',{options:{lstmOnly:true,corePath:paths.core,logging:false}});
   await run('loadLanguage',{langs:languages,options:{langPath:paths.languages,gzip:true,cacheMethod:'none',lstmOnly:true}});
   await run('initialize',{langs:languages,oem:1,config:{}});
   initialized=true;
  },
  async read(image:Uint8Array,rectangle:{left:number;top:number;width:number;height:number},mode:'text'|'number'):Promise<OcrCell>{
   if(!initialized||closed||!(image instanceof Uint8Array)||image.length>30*1024*1024||!Object.values(rectangle).every(Number.isSafeInteger)||rectangle.left<0||rectangle.top<0||rectangle.width<=0||rectangle.height<=0||rectangle.width*rectangle.height>16_000_000)throw new Error(message);
   const data=await run('recognize',{image,options:{rectangle,tessedit_pageseg_mode:'7',user_defined_dpi:'216',...(mode==='number'?{tessedit_char_whitelist:'0123456789,-'}:{})},output:{text:true,blocks:false,debug:false}});
   if(typeof data?.text!=='string'||!Number.isFinite(data.confidence))throw new Error(message);return {text:data.text,confidence:data.confidence};
  },
  async readPage(image: Uint8Array): Promise<string> {
   if (!initialized || closed || !(image instanceof Uint8Array) || image.length > 30 * 1024 * 1024) throw new Error(message);
   const data = await run('recognize', {
    image, options: { tessedit_pageseg_mode: '11', user_defined_dpi: '180' },
    output: { text: false, tsv: true, blocks: false, debug: false },
   });
   if (typeof data?.tsv !== 'string' || data.tsv.length > 2_000_000) throw new Error(message);
   return data.tsv;
  },
 };
}
