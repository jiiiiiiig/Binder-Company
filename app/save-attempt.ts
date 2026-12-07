export type SaveStage='latest'|'settings'|'prepare'|'write';
export type SaveAttempt={signal:AbortSignal;stage:(stage:SaveStage)=>void;checkpoint:()=>void};
export const SAVE_WAIT_MS=30000;
export class SaveRejectedError extends Error{
 readonly reason:'permission'|'write'|'latest'|'settings'|'client-update'|'audit'|'server-timeout';
 constructor(reason:SaveRejectedError['reason']){super('BINDER_SAVE_REJECTED');this.reason=reason;}
}
export class SaveWaitError extends Error{
 readonly stage:SaveStage;
 readonly writeStarted:boolean;
 constructor(stage:SaveStage,writeStarted:boolean){super('BINDER_SAVE_WAIT_EXPIRED');this.name='SaveWaitError';this.stage=stage;this.writeStarted=writeStarted;}
}
export const saveProgressLabel=(stage:SaveStage)=>({latest:'최신 저장 확인 중',settings:'기존 설정 확인 중',prepare:'변경 내역 정리 중',write:'서버 저장 응답 확인 중'})[stage];
export function saveFailureMessage(error:unknown){
 if(error instanceof SaveRejectedError)return {
  permission:'저장 권한 없음 · 작성 내용 유지',write:'저장 실패 · 작성 내용 유지',
  latest:'최신 자료 확인 실패 · 작성 내용 유지',settings:'기존 보험 제외 설정 확인 실패 · 작성 내용 유지',
  'client-update':'구버전 저장 방식 차단 · 작성 내용을 보존한 뒤 최신 BINDER에서 다시 저장해주세요',
  audit:'수정 이력 검증 실패 · 저장하지 않음 · 작성 내용 유지',
  'server-timeout':'서버 저장 검사 시간 초과 · 저장하지 않음 · 작성 내용 유지 · 다시 저장해주세요',
 }[error.reason];
 if(error instanceof SaveWaitError){
  return error.writeStarted
   ?'저장 응답 지연 · 작성 내용 유지 · 다시 저장하면 최신 값과 대조합니다'
   :`${saveProgressLabel(error.stage).replace(/ 중$/,'')} 응답 지연 · 작성 내용 유지 · 다시 저장해주세요`;
 }
 return '저장 상태를 확인하지 못했습니다 · 작성 내용 유지';
}
/** Expired requests may not submit a later write or replace an editor's draft. */
export async function boundedSave<T>(operation:(attempt:SaveAttempt)=>Promise<T>,options:{timeoutMs?:number;onStage?:(stage:SaveStage)=>void}={}){
 const timeoutMs=options.timeoutMs??SAVE_WAIT_MS;
 if(!Number.isFinite(timeoutMs)||timeoutMs<=0)throw new Error('Invalid save deadline');
 const controller=new AbortController(),deadline=Date.now()+timeoutMs;
 let active=true,stage:SaveStage='latest',writeStarted=false;
 const expired=()=>new SaveWaitError(stage,writeStarted);
 const checkpoint=()=>{if(!active||Date.now()>=deadline){active=false;controller.abort();throw expired();}};
 const attempt:SaveAttempt={signal:controller.signal,checkpoint,stage(next){checkpoint();stage=next;if(next==='write')writeStarted=true;options.onStage?.(next);}};
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{
  const timeout=new Promise<never>((_resolve,reject)=>{timer=setTimeout(()=>{active=false;controller.abort();reject(expired());},timeoutMs);});
  // Start immediately so the in-flight guard also covers a second click this turn.
  return await Promise.race([operation(attempt),timeout]);
 }finally{active=false;if(timer!==undefined)clearTimeout(timer);controller.abort();}
}
