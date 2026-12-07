import type {EvidenceSession,EvidenceOriginal} from './pdf-evidence-browser';
import type {InsuranceType} from './insurance';
type Input={target:string;origin:string;catalogSha256:string;originals:EvidenceSession;active:()=>boolean;read:(file:File,month:string,type:InsuranceType)=>Promise<EvidenceOriginal>;transport?:typeof fetch};
const digest=async(b:Uint8Array)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b as Uint8Array<ArrayBuffer>)),n=>n.toString(16).padStart(2,'0')).join('');
/** Public, reviewed demo files only. Does not read or create insurance amount notices. */
export async function restoreDemoEvidence(input:Input){
 if(input.target!=='demo'||!input.active())return 0;
 if(!/^[a-f0-9]{64}$/.test(input.catalogSha256))throw new Error('데모 PDF 설정을 확인해주세요.');
 const request=input.transport||fetch;
 const get=async(path:string,max:number)=>{const response=await request(new URL('/demo-documents/'+path,input.origin),{redirect:'error',credentials:'omit',cache:'no-store'});if(!response.ok)throw new Error('데모 PDF 연결 실패');const bytes=new Uint8Array(await response.arrayBuffer());if(bytes.length>max)throw new Error('데모 PDF 크기 확인 필요');return bytes;};
 const bytes=await get('catalog.json',64000);if(!input.active())return 0;if(await digest(bytes)!==input.catalogSha256)throw new Error('데모 PDF 목록 확인 필요');
 const catalog=JSON.parse(new TextDecoder().decode(bytes));if(catalog.schemaVersion!==1||!Array.isArray(catalog.files)||catalog.files.length!==48)throw new Error('데모 PDF 목록 확인 필요');
 let count=0;const seen=new Set<string>();
 for(const item of catalog.files){
  if(!input.active())break;
  if(!item||!/^insurance-2026-(?:0[1-9]|1[0-2])-(?:health|pension|employment|accident)\.pdf$/.test(item.file)||!/^[a-f0-9]{64}$/.test(item.sha256)||seen.has(item.file)||item.file!==`insurance-${item.month}-${item.type}.pdf`)throw new Error('데모 PDF 항목 확인 필요');
  seen.add(item.file);if(input.originals.get(item.month,item.type))continue;
  const data=await get(item.file,2_000_000);let original:EvidenceOriginal|undefined,retained=false;
  try{if(await digest(data)!==item.sha256)throw new Error('데모 PDF 무결성 확인 필요');if(!input.active())break;
   original=await input.read(new File([data],item.file,{type:'application/pdf'}),item.month,item.type);
   if(!input.active()||input.originals.get(item.month,item.type))continue; // Never replace a user's newly selected file.
   original.example=true;input.originals.put(original);retained=true;count++;
  }finally{data.fill(0);if(original&&!retained)original.bytes.fill(0);}
 }
 return count;
}
