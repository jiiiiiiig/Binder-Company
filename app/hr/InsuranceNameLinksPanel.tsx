"use client";
import { useEffect,useMemo,useState } from 'react';
import type { BinderAccessRole } from '../access-control';
import { useScopedState } from '../ui/useScopedState';
import { canManageHr } from './evidence';
import { insuranceNameChoices,normalizeInsuranceName,type InsuranceNameLink } from './name-links';
import { loadInsuranceNameLinks,rememberInsuranceNameLinks } from './store';
const defaultRepository={load:loadInsuranceNameLinks,save:rememberInsuranceNameLinks};
export default function InsuranceNameLinksPanel({role,employees,onSaved,repository=defaultRepository}:{role:BinderAccessRole;employees:{id:string;name:string}[];onSaved:()=>void;repository?:typeof defaultRepository}){
 const scope=useMemo(()=>({role,repository}),[role,repository]);
 const [links,setLinks]=useScopedState<InsuranceNameLink[]>(scope,()=>[]),[documentName,setDocumentName]=useState(''),[employeeId,setEmployeeId]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useScopedState(scope,()=>'' ),[message,setMessage]=useState('');
 useEffect(()=>{let active=true;if(!canManageHr(role))return;void repository.load().then(value=>{if(active)setLinks(value);}).catch(()=>{if(active)setError('이름 연결을 불러오지 못했습니다. 다시 열어주세요.');});return()=>{active=false;};},[role,repository,setLinks,setError]);
 if(!canManageHr(role))return null;
 async function save(){
  setBusy(true);setError('');setMessage('');
  try{
   if(!documentName.trim()||!employeeId)throw new Error('문서 이름과 Binder 직원을 선택해주세요.');
   const latest=await repository.load(),key=normalizeInsuranceName(documentName),previous=links.filter(link=>normalizeInsuranceName(link.documentName)===key),current=latest.filter(link=>normalizeInsuranceName(link.documentName)===key);
   if(JSON.stringify(previous)!==JSON.stringify(current)){setLinks(latest);throw new Error('다른 사용자가 이름 연결을 변경했습니다. 최신 연결을 확인한 뒤 다시 저장해주세요.');}
   const choices=insuranceNameChoices([{key:'choice',name:documentName.trim()}],{choice:employeeId},employees,latest);
   await repository.save(choices);setLinks(await repository.load());setDocumentName('');setEmployeeId('');setMessage('이름 연결을 저장했습니다. 다음 자료 업로드와 급여·출력 계산에 적용합니다.');onSaved();
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 return <section className="hr-panel hr-name-links-section" aria-label="문서 이름과 직원 연결"><header className="hr-toolbar"><div><h2>문서 이름과 직원 연결</h2><p>한 번 확인한 이름 연결은 다른 보험·월과 참여연구원현황표에서도 재사용합니다.</p></div></header><details className="hr-evidence"><summary>연결 목록·설정 열기</summary>
  <div className="hr-table-scroll"><table><thead><tr><th>문서에 나오는 이름</th><th>Binder에서 쓰는 이름</th><th>변경</th></tr></thead><tbody>{links.map(link=><tr key={normalizeInsuranceName(link.documentName)}><th>{link.documentName}</th><td>{link.employeeId==='excluded'?'해당 없음':employees.find(employee=>employee.id===link.employeeId)?.name||'직원 연결 확인 필요'}</td><td><button type="button" className="ghost" disabled={busy} onClick={()=>{setDocumentName(link.documentName);setEmployeeId(link.employeeId);setMessage('');}}>연결 변경</button></td></tr>)}</tbody></table></div>
  {!links.length&&<p>아직 저장된 이름 연결이 없습니다.</p>}
  <label>문서에 나오는 이름<input aria-label="연결할 문서 이름" value={documentName} disabled={busy} onChange={e=>setDocumentName(e.target.value)}/></label>
  <label>Binder에서 쓰는 이름<select aria-label="연결할 Binder 직원" value={employeeId} disabled={busy} onChange={e=>setEmployeeId(e.target.value)}><option value="">직원 선택</option>{employees.map(employee=><option key={employee.id} value={employee.id}>{employee.name}</option>)}<option value="excluded">해당 없음</option></select></label>
  <button type="button" className="primary" disabled={busy||!documentName.trim()||!employeeId} onClick={()=>void save()}>{busy?'저장 중…':'이름 연결 저장'}</button>
  <p>기존 보험 금액은 수정하지 않습니다. 이미 다른 현재 직원에게 연결된 금액이나 중복 연결은 자료 업로드 화면에서 확인해야 합니다.</p>
  {error&&<p role="alert" className="hr-error">{error}</p>}{message&&<p role="status">{message}</p>}
 </details></section>;
}
