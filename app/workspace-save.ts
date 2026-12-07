import { diffData,findConflicts,valueAt,type DataPatch } from './collaboration.ts';
import type { SaveAttempt } from './save-attempt.ts';

export type WorkspaceSnapshot<T>={data:T;updatedAt:string};
type Prepared<T>={data:T;updatedAt:string};
type Result<T>=
 | {kind:'saved';snapshot:WorkspaceSnapshot<T>}
 | {kind:'conflict';snapshot:WorkspaceSnapshot<T>;conflicts:DataPatch[]}
 | {kind:'busy'|'unconfirmed'|'strict-race'};
const editable=<T extends object>(data:T)=>{const {history:_,...rest}=data as T&{history?:unknown};void _;return rest;};
const equal=(left:unknown,right:unknown)=>JSON.stringify(left)===JSON.stringify(right);

/** Compare only intentional fields; deleting a parent also conflicts with its edited child. */
export function workspaceConflicts<T extends object>(base:T,latest:T,patches:DataPatch[]){
 const remote=diffData(editable(base),editable(latest));
 return findConflicts(patches,remote).filter(patch=>!equal(valueAt(latest,patch.path),patch.after));
}

/** The DB timestamp check remains atomic. A lost race is rebased, never blindly overwritten. */
export async function saveWorkspace<T extends object>(options:{
 initial:WorkspaceSnapshot<T>;patches:DataPatch[];attempt:SaveAttempt;
 prepare:(latest:T,patches:DataPatch[],updatedAt:string)=>Prepared<T>;
 write:(prepared:Prepared<T>,expectedUpdatedAt:string)=>Promise<string|null>;
 refresh:()=>Promise<WorkspaceSnapshot<T>>;
 strictVersion?:boolean;maximumAttempts?:number;
}):Promise<Result<T>>{
 const {initial,patches,attempt}=options;
 const maximum=options.maximumAttempts??4;
 if(!Number.isInteger(maximum)||maximum<1||maximum>6)throw Error('Invalid workspace save retry limit');
 let latest=initial;
 for(let index=0;index<maximum;index++){
  attempt.checkpoint();
  const conflicts=workspaceConflicts(initial.data,latest.data,patches);
  if(conflicts.length)return {kind:'conflict',snapshot:latest,conflicts};
  const pending=patches.filter(patch=>!equal(valueAt(latest.data,patch.path),patch.after));
  // A previous uncertain response may already have saved exactly these edits.
  if(!pending.length)return {kind:'saved',snapshot:latest};
  attempt.stage('prepare');
  const prepared=options.prepare(latest.data,pending,latest.updatedAt);
  attempt.checkpoint();attempt.stage('write');
  const saved=await options.write(prepared,latest.updatedAt);
  attempt.checkpoint();
  if(saved)return {kind:'saved',snapshot:{data:prepared.data,updatedAt:saved}};
  if(options.strictVersion)return {kind:'strict-race'};
  if(index===maximum-1)return {kind:'busy'};
  attempt.stage('latest');
  const refreshed=await options.refresh();attempt.checkpoint();
  // An unchanged timestamp means the update was not confirmed, not a concurrent save.
  if(refreshed.updatedAt===latest.updatedAt)return {kind:'unconfirmed'};
  latest=refreshed;
 }
 return {kind:'busy'};
}
