import { supabase } from '../supabase';
import { hasControlCharacters } from '../text-safety.ts';
import { assertValidFinanceData,type FinanceAttachment,type FinanceData,type FinanceEntityType } from './model';

export type FinanceAccess='owner'|'editor'|'viewer';
export type FinanceSnapshot={data:FinanceData;revision:number;role:FinanceAccess;updatedAt?:string|null};
export type StoredFinanceAttachment=FinanceAttachment&{revision:number};
export type FinanceMember={email:string;role:'editor'|'viewer';active:boolean;version:number;updatedAt:string};
export const FINANCE_BUCKET='finance-evidence';
export const FINANCE_FILE_LIMIT=20*1024*1024;
const MIME:Record<string,string>={pdf:'application/pdf',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',xls:'application/vnd.ms-excel',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg'};

export class FinanceStoreError extends Error{
 readonly code:string;
 constructor(message:string,code='UNKNOWN'){super(message);this.name='FinanceStoreError';this.code=code;}
}
function failed(error:{code?:string;message:string;statusCode?:string|number;status?:number}):never{
 const code=error.code||String(error.statusCode??error.status??'UNKNOWN');
 if(code==='40001'||code==='PT409')throw new FinanceStoreError('다른 사용자가 먼저 변경했습니다. 최신 자료를 다시 불러와 확인해주세요.',code);
 if(code==='42501')throw new FinanceStoreError('매출·매입 접근 또는 수정 권한이 없습니다.',code);
 if(code==='28000'||code==='401'||code==='PGRST301')throw new FinanceStoreError('로그인 상태를 다시 확인해주세요.',code);
 if(code==='42P01'||code==='PGRST202')throw new FinanceStoreError('매출·매입 저장소가 아직 준비되지 않았습니다. 기존 BINDER 자료에는 영향이 없습니다.',code);
 throw new FinanceStoreError(error.message||'매출·매입 요청을 처리하지 못했습니다.',code);
}
function snapshot(value:unknown):FinanceSnapshot{
 const row=value as FinanceSnapshot;
 if(!row||!['owner','editor','viewer'].includes(row.role)||!Number.isSafeInteger(row.revision)||row.revision<0)throw new Error('저장소 응답 형식이 올바르지 않습니다.');
 assertValidFinanceData(row.data);return row;
}
export async function getFinanceAccess(signal?:AbortSignal):Promise<FinanceAccess|null>{
 const query=supabase.rpc('binder_finance_role');
 const {data,error}=await (signal?query.abortSignal(signal):query);if(error)failed(error);
 return data==='owner'||data==='editor'||data==='viewer'?data:null;
}
export async function loadFinance(signal?:AbortSignal):Promise<FinanceSnapshot>{
 const query=supabase.rpc('binder_finance_snapshot');const {data,error}=await (signal?query.abortSignal(signal):query);if(error)failed(error);return snapshot(data);
}
/** Small, authorized version checks. Attachment changes do not always revise finance_state. */
export async function loadFinanceStamp(signal?:AbortSignal):Promise<{key:string;role:FinanceAccess}>{
 const state=supabase.from('finance_state').select('revision,updated_at').eq('id',1);
 const files=supabase.from('finance_attachments').select('id,revision,status,updated_at').order('id');
 const [role,stateResult,fileResult]=await Promise.all([getFinanceAccess(signal),(signal?state.abortSignal(signal):state).maybeSingle(),signal?files.abortSignal(signal):files]);
 if(!role)throw new FinanceStoreError('매출·매입 접근 권한이 없습니다.','42501');
 if(stateResult.error)failed(stateResult.error);if(fileResult.error)failed(fileResult.error);
 return {role,key:JSON.stringify({role,state:stateResult.data,files:fileResult.data})};
}
export async function saveFinance(data:FinanceData,expectedRevision:number):Promise<FinanceSnapshot>{
 assertValidFinanceData(data);
 if(!Number.isSafeInteger(expectedRevision)||expectedRevision<0)throw new Error('저장 버전을 확인해주세요.');
 const {data:saved,error}=await supabase.rpc('binder_finance_save',{p_payload:{...data,attachments:[]},p_expected_revision:expectedRevision});if(error)failed(error);return snapshot(saved);
}
export async function loadMembers():Promise<FinanceMember[]>{
 const {data,error}=await supabase.from('finance_members').select('email,role,active,version,updated_at').order('email');if(error)failed(error);
 return (data||[]).map(row=>({email:row.email,role:row.role,active:row.active,version:row.version,updatedAt:row.updated_at}));
}
export async function upsertMember(member:Pick<FinanceMember,'email'|'role'|'active'>&{version?:number},expectedVersion=member.version??0):Promise<void>{
 const {error}=await supabase.rpc('binder_finance_member',{p_email:member.email.trim().toLowerCase(),p_role:member.role,p_active:member.active,p_expected_version:expectedVersion});if(error)failed(error);
}
export async function removeMember(member:FinanceMember|string,expectedVersion?:number):Promise<void>{
 const target=typeof member==='string'?(await loadMembers()).find(m=>m.email===member.trim().toLowerCase()):member;
 if(!target)throw new Error('권한 항목을 찾지 못했습니다.');await upsertMember({...target,active:false},expectedVersion??target.version);
}
export type FinanceUploadInput={entityType:FinanceEntityType;entityId:string;documentType:string;previousAttachmentId?:string};
function fileMime(file:File,bytes:Uint8Array):string{
 const ext=file.name.split('.').at(-1)?.toLowerCase()??'',mime=MIME[ext];
 if(!mime||file.size<1||file.size>FINANCE_FILE_LIMIT||(/[/\\]/.test(file.name)||hasControlCharacters(file.name)))throw new Error('PDF·Excel·Word·PNG·JPG 파일만 20MiB 이하로 등록할 수 있습니다.');
 const prefix=(...v:number[])=>v.every((n,i)=>bytes[i]===n);
 const valid=ext==='pdf'?prefix(37,80,68,70,45):ext==='png'?prefix(137,80,78,71,13,10,26,10):['jpg','jpeg'].includes(ext)?prefix(255,216,255):ext==='xls'?prefix(208,207,17,224,161,177,26,225):prefix(80,75,3,4);
 if(!valid)throw new Error('파일 확장자와 실제 형식이 다릅니다.');return mime;
}
const hex=(buffer:ArrayBuffer)=>[...new Uint8Array(buffer)].map(n=>n.toString(16).padStart(2,'0')).join('');
export async function uploadFinanceAttachment(file:File,input:FinanceUploadInput):Promise<StoredFinanceAttachment>{
 if(file.size<1||file.size>FINANCE_FILE_LIMIT)throw new Error('파일은 20MiB 이하로 선택해주세요.');
 const bytes=new Uint8Array(await file.arrayBuffer()),mimeType=fileMime(file,bytes),checksum=hex(await crypto.subtle.digest('SHA-256',bytes));
 const {data:pending,error}=await supabase.rpc('binder_finance_prepare_upload',{p_entity_type:input.entityType,p_entity_id:input.entityId,p_document_type:input.documentType,p_file_name:file.name,p_mime_type:mimeType,p_size:file.size,p_checksum:checksum,p_previous_id:input.previousAttachmentId??null});if(error)failed(error);
 const attachment=pending as StoredFinanceAttachment;
 if(!attachment?.id||!attachment.path||attachment.status!=='pending')throw new Error('첨부 등록 응답을 확인하지 못했습니다.');
 const {error:uploadError}=await supabase.storage.from(FINANCE_BUCKET).upload(attachment.path,bytes,{contentType:mimeType,upsert:false,cacheControl:'0'});
 if(uploadError)failed({...uploadError,message:`원본 업로드 실패: ${uploadError.message}`});
 const {data:active,error:finalizeError}=await supabase.rpc('binder_finance_finalize_upload',{p_id:attachment.id});if(finalizeError)failed(finalizeError);return active as StoredFinanceAttachment;
}
async function statusAttachment(attachment:FinanceAttachment&{revision?:number},status:'active'|'trashed'):Promise<StoredFinanceAttachment>{
 if(!Number.isSafeInteger(attachment.revision)||!attachment.revision)throw new Error('최신 첨부 목록을 다시 불러와주세요.');
 const {data,error}=await supabase.rpc('binder_finance_attachment_status',{p_id:attachment.id,p_status:status,p_expected_revision:attachment.revision});if(error)failed(error);return data as StoredFinanceAttachment;
}
export const trashFinanceAttachment=(attachment:FinanceAttachment&{revision?:number})=>statusAttachment(attachment,'trashed');
export const restoreFinanceAttachment=(attachment:FinanceAttachment&{revision?:number})=>statusAttachment(attachment,'active');
export async function downloadFinanceAttachment(attachment:Pick<FinanceAttachment,'id'>):Promise<Blob>{
 const {data:record,error}=await supabase.rpc('binder_finance_download',{p_id:attachment.id});if(error)failed(error);
 const authoritative=record as StoredFinanceAttachment;
 const {data,error:downloadError}=await supabase.storage.from(FINANCE_BUCKET).download(authoritative.path);if(downloadError)failed({...downloadError,message:`첨부 다운로드 실패: ${downloadError.message}`});
 if(!data||data.size!==authoritative.size)throw new Error('원본 파일의 크기가 등록 자료와 다릅니다.');
 if(hex(await crypto.subtle.digest('SHA-256',await data.arrayBuffer()))!==authoritative.checksum)throw new Error('원본 파일의 해시가 등록 자료와 다릅니다.');
 return data;
}
