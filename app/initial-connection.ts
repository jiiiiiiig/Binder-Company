export type ConnectionStage='session'|'permission'|'data';
export const INITIAL_CONNECTION_TIMEOUT_MS=15000;
export function connectionTimeoutMessage(stage:ConnectionStage){
 const label={session:'로그인 상태',permission:'접근 권한',data:'저장 자료'}[stage];
 return `${label} 확인 응답이 지연되고 있습니다. 잠시 후 연결을 다시 확인해주세요.`;
}
/** Fixed descriptions only: database messages can contain private query values. */
export function connectionFailure(stage:ConnectionStage,cause:unknown){
 const value=cause&&typeof cause==='object'?cause as {code?:unknown;status?:unknown;statusCode?:unknown;name?:unknown}:{};
 const rawCode=typeof value.code==='string'?value.code:'';
 const code=/^(?:PGRST[0-9X]{3}|42501|28000|401|403|502|503|504|521|522|524)$/.test(rawCode)?rawCode:'CONNECTION_ERROR';
 const rawStatus=value.status??value.statusCode;
 const status=typeof rawStatus==='number'?rawStatus:typeof rawStatus==='string'&&/^\d{3}$/.test(rawStatus)?Number(rawStatus):0;
 const retryConnection=/^PGRST00[0-3]$/.test(code)||code==='PGRSTX00'||/^(502|503|504|521|522|524)$/.test(code)||(status>=500&&status<=599)||value.name==='AbortError'||value.name==='TimeoutError'||value.name==='TypeError';
 if(retryConnection)return {code,message:connectionTimeoutMessage(stage),retryConnection:true};
 if(['42501','28000','401','403','PGRST301','PGRST303'].includes(code))return {code,message:'로그인 상태와 접근 권한을 다시 확인해주세요.',retryConnection:false};
 return {code,message:`${{session:'로그인 상태',permission:'접근 권한',data:'저장 자료'}[stage]}를 확인하지 못했습니다. 다시 시도해주세요.`,retryConnection:stage!=='session'};
}
/** Only the initial connection is timed. Never expire an editor during token refresh. */
export function watchInitialConnection(onTimeout:(stage:ConnectionStage)=>void){
 const controller=new AbortController();let stage:ConnectionStage='session',current=true,pending=true;
 const timer=setTimeout(()=>{
  if(!pending||!current)return;pending=false;current=false;
  try{onTimeout(stage);}finally{controller.abort();}
 },INITIAL_CONNECTION_TIMEOUT_MS);
 return {
  signal:controller.signal,
  isCurrent:()=>current,
  stage:(next:ConnectionStage)=>{if(pending)stage=next;},
  complete:()=>{pending=false;clearTimeout(timer);},
  cancel:()=>{current=false;pending=false;clearTimeout(timer);controller.abort();},
 };
}
