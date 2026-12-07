import { applyPatches,diffData,pathsOverlap,valueAt,type DataPatch } from './collaboration.ts';
type Projects={projects:{id:string}[]};
const editable=<T extends object>(value:T)=>{const {history:_,...rest}=value as T&{history?:unknown};void _;return rest;};
const isProject=(patch:DataPatch,id:string)=>patch.path[0]?.type==='property'&&patch.path[0].key==='projects'&&patch.path[1]?.type==='key'&&patch.path[1].key==='id'&&patch.path[1].value===id;
/** Persist only this project's intentional edits, including work done before opening its dialog. */
export function projectSavePatches<T extends Projects>(base:T,current:T,opened:{id:string},draft:{id:string},isNew=false){
 if(opened.id!==draft.id||!draft.id)throw new Error('과제 식별자가 일치하지 않습니다.');
 if(!isNew&&!current.projects.some(p=>p.id===draft.id))throw new Error('과제가 변경되었거나 삭제되었습니다. 다시 확인해주세요.');
 if(isNew&&(base.projects.some(p=>p.id===draft.id)||current.projects.some(p=>p.id===draft.id)))throw new Error('이미 존재하는 과제입니다.');
 const dialog=diffData({projects:isNew?[]:[opened]},{projects:[draft]});
 const desired=applyPatches(current,dialog);
 return diffData(editable(base),editable(desired)).filter(patch=>isProject(patch,draft.id));
}
export function staleProjectEdits(latest:unknown,patches:DataPatch[]){
 return patches.filter(p=>JSON.stringify(valueAt(latest,p.path))!==JSON.stringify(p.before)&&JSON.stringify(valueAt(latest,p.path))!==JSON.stringify(p.after));
}
/** Keep other drafts and edits typed while a request was in flight. Never save those implicitly. */
export function retainUnsubmittedDrafts<T extends object>(saved:T,base:T,submittedUi:T,currentUi:T,submitted:DataPatch[]):T{
 const remaining=diffData(editable(base),editable(submittedUi)).filter(p=>!submitted.some(s=>pathsOverlap(p.path,s.path)));
 const duringRequest=diffData(editable(submittedUi),editable(currentUi));
 return applyPatches(saved,[...remaining,...duringRequest]);
}
