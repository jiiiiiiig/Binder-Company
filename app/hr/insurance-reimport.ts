import {compareNotices,validateNotice,type InsuranceNotice} from './insurance.ts';

/** A parser repair can recover new staff from the same bytes. Hash equality alone
 * never means that the stored employee rows are complete or correctly linked. */
export function planInsuranceReimport(previous:InsuranceNotice|null,next:InsuranceNotice,skippedRows=0){
 validateNotice(next);
 if(!previous)return {action:'save' as const,changes:[]};
 validateNotice(previous);
 const changes=compareNotices(previous,next);
 const retained=new Set(next.entries.map(entry=>entry.employeeId));
 const kept=previous.entries.filter(entry=>!retained.has(entry.employeeId));
 // Update complete selected rows without deleting omitted old rows. A composite
 // source fingerprint intentionally cannot be attached as one physical PDF.
 // Evidence stays blocked until a complete matching original is registered.
 if(skippedRows>0&&kept.length){
  const actualChanges=changes.filter(change=>change.kind!=='missing');
  const merged={...next,entries:[...next.entries,...kept].map((entry,index)=>({...entry,sourceRow:'row-'+(index+1)}))};
  return {action:actualChanges.length?'merge' as const:'unchanged-partial' as const,changes:actualChanges,merged,retainedEmployees:kept.length};
 }
 const identicalRows=next.entries.length===previous.entries.length&&next.entries.every(entry=>previous.entries.some(old=>
  old.employeeId===entry.employeeId&&old.employeeName===entry.employeeName&&old.sourceRow===entry.sourceRow));
 if(previous.sourceHash===next.sourceHash&&!changes.length&&identicalRows)return {action:'link' as const,changes};
 return {action:changes.length?'review' as const:'save' as const,changes};
}

export async function partialInsuranceFingerprint(previousHash:string,nextHash:string){
 const bytes=new TextEncoder().encode('BINDER partial insurance sources v1\n'+previousHash+'\n'+nextHash);
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
}

export function assertInsuranceWriteReceipt(expected:InsuranceNotice,saved:InsuranceNotice){
 validateNotice(saved);
 if(saved.month!==expected.month||saved.type!==expected.type||saved.version!==expected.version||saved.sourceHash!==expected.sourceHash
  ||saved.entries.length!==expected.entries.length||compareNotices(expected,saved).length
  ||expected.entries.some(entry=>!saved.entries.some(row=>row.employeeId===entry.employeeId&&row.sourceRow===entry.sourceRow)))
  throw new Error('등록 결과가 선택한 직원·금액과 일치하지 않아 완료로 표시하지 않습니다. 최신 등록 내역을 확인해주세요.');
}
