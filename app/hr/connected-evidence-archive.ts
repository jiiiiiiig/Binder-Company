import {zipSync} from 'fflate';
import {evidenceFileLabels,requireEvidenceMonth} from './evidence-zip.ts';
import type {EvidenceOriginal} from './evidence-session.ts';
/** Partial sets are allowed. Only freshly generated masked PDFs enter an archive. */
export async function connectedEvidenceArchive(input:{files:EvidenceOriginal[];mask:(file:EvidenceOriginal)=>Promise<Uint8Array>;isCurrent:()=>boolean;progress?:(index:number,total:number,file:EvidenceOriginal)=>void;maxBytes?:number}):Promise<Uint8Array>{
 if(!input.files.length)throw new Error('연결한 PDF를 선택해주세요.');const files:Record<string,Uint8Array>={};let total=0;
 const verify=()=>{if(!input.isCurrent())throw new Error('과제·참여인력 또는 PDF 연결이 바뀌었습니다. 다시 내려받아주세요.');};
 try{
  for(const [index,file] of input.files.entries()){
   verify();requireEvidenceMonth(file.month);const name=`${file.month}/${evidenceFileLabels[file.type]}.pdf`;if(!evidenceFileLabels[file.type]||files[name])throw new Error('같은 월·보험 PDF가 중복되어 있습니다.');
   input.progress?.(index+1,input.files.length,file);const bytes=await input.mask(file);files[name]=bytes;verify();
   if(String.fromCharCode(...bytes.slice(0,5))!=='%PDF-')throw new Error('마스킹 PDF 생성 결과를 확인하지 못했습니다.');
   total+=bytes.length;if(total>(input.maxBytes??192*1024*1024))throw new Error('마스킹 결과가 큽니다. 월을 나누어 내려받아주세요.');
  }
  verify();return zipSync(files,{level:0});
 }finally{for(const bytes of Object.values(files))bytes.fill(0);}
}
