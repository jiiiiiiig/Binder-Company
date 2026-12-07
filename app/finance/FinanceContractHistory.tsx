"use client";
import { useEffect,useState } from 'react';
import { visibleDemoLabel } from '../demo-labels';
import { supabase } from '../supabase';
import { useScopedState } from '../ui/useScopedState';
import type { FinanceData } from './model';

type AuditRow={id:string;action:string;actor_email:string;created_at:string;target:string;before_value:unknown;after_value:unknown};
const record=(value:unknown):Record<string,unknown>=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
const list=(value:unknown):Record<string,unknown>[]=>Array.isArray(value)?value.map(record):[];
const auditText=(value:unknown)=>visibleDemoLabel(JSON.stringify(value,null,2),process.env.NEXT_PUBLIC_BINDER_ENVIRONMENT||'');
/** Discard revision timestamps and unrelated contracts before displaying a state-save audit. */
export function contractAuditScope(value:unknown,contractId:string){
 const payload=record(record(value).payload),invoices=list(payload.invoices).filter(i=>i.contractId===contractId),ids=new Set(invoices.map(i=>i.id));
 const allocations=list(payload.allocations).filter(a=>ids.has(a.invoiceId)),bankIds=new Set(allocations.map(a=>a.bankTransactionId));
 return {contract:list(payload.contracts).find(c=>c.id===contractId)||null,invoices,allocations,creditOffsets:list(payload.creditOffsets).filter(o=>ids.has(o.invoiceId)||ids.has(o.creditInvoiceId)),bankTransactions:list(payload.bankTransactions).filter(t=>bankIds.has(t.id))};
}
export function relevantContractAudit(row:AuditRow,contractId:string,data:FinanceData){
 if(row.action==='state.save'){
  const before=contractAuditScope(row.before_value,contractId),after=contractAuditScope(row.after_value,contractId);
  return JSON.stringify(before)!==JSON.stringify(after)?{before,after}:null;
 }
 if(!row.action.startsWith('attachment.'))return null;
 const attachment=data.attachments.find(a=>a.id===row.target),details=record(row.after_value||row.before_value);
 const type=attachment?.entityType||details.entity_type,id=attachment?.entityId||details.entity_id;
 if((type==='contract'&&id===contractId)||(type==='invoice'&&data.invoices.some(i=>i.id===id&&i.contractId===contractId)))return {before:row.before_value,after:row.after_value};
 return null;
}
export default function FinanceContractHistory({contractId,data,local}:{contractId:string;data:FinanceData;local:boolean}){
 const [open,setOpen]=useState(false),[rows,setRows]=useState<AuditRow[]>([]),[error,setError]=useState(''),[loading,setLoading]=useScopedState(`${open}:${contractId}:${local}`,()=>false,previous=>open&&!local?true:previous);
 useEffect(()=>{let live=true;if(!open||local)return;
  void supabase.from('finance_audit').select('id,action,actor_email,created_at,target,before_value,after_value').order('created_at',{ascending:false}).limit(100).then(({data:records,error:failure})=>{if(!live)return;setLoading(false);if(failure)setError(failure.message);else{setRows((records||[]) as AuditRow[]);setError('')}});
  return()=>{live=false};
 },[open,contractId,local,setLoading]);
 const relevant=rows.flatMap(row=>{const scope=relevantContractAudit(row,contractId,data);return scope?[{...row,...scope}]:[]});
 const actionLabel=(action:string)=>action==='state.save'?'계약·거래 변경':action==='attachment.finalize'?'증빙 등록':action==='attachment.trashed'?'증빙 휴지통 이동':action==='attachment.active'?'증빙 복원':action==='attachment.download.request'?'증빙 다운로드':action==='attachment.prepare'?'증빙 등록 시작':action;
 return <details className="finance-contract-history" open={open} onToggle={e=>setOpen(e.currentTarget.open)}><summary>이 계약의 변경 이력</summary>{open&&<><p className="finance-hint">전체 최근 100건에서 이 계약에 관련된 기록만 표시합니다.</p>{error&&<p role="alert" className="finance-error">{error}</p>}{loading?<p>이력을 불러오는 중…</p>:<div className="finance-audit-list">{relevant.map(row=><details key={row.id}><summary><time>{new Date(row.created_at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})}</time><span>{row.actor_email}</span><strong>{actionLabel(row.action)}</strong></summary><div className="finance-audit-diff"><div><h4>변경 전</h4><pre>{auditText(row.before)}</pre></div><div><h4>변경 후</h4><pre>{auditText(row.after)}</pre></div></div></details>)}{!relevant.length&&<p className="finance-hint">{local?'로컬 점검에서는 운영 이력을 불러오지 않습니다.':'최근 기록에 해당 계약의 변경이 없습니다.'}</p>}</div>}</>}</details>;
}
