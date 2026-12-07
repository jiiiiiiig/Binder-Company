"use client";
import {useEffect,useState} from 'react';
import {calculatePayroll,payrollSettingsForMonth,type EmployeeHrProfile,type PayrollSettings} from './payroll';
import {saveProfile} from './profile-store';
import type {LaborEmployee} from './labor-engine';
import type {InsuranceNotice} from './insurance';
import HrDialog from './HrDialog';
import './hr.css';
import {calendarMinimumMonth} from '../runtime-environment';
const money=(n:number|null|undefined)=>n==null?'—':n.toLocaleString('ko-KR');
const today=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Seoul'}).slice(0,7);
export default function PayrollPanel({employees,notices,profiles,onProfiles,onDirtyChange}:{employees:(LaborEmployee&{name:string})[];notices:InsuranceNotice[];profiles:EmployeeHrProfile[];onProfiles:(p:EmployeeHrProfile[])=>void;onDirtyChange:(v:boolean)=>void}){
 const [month,setMonth]=useState(today),[draft,setDraft]=useState<EmployeeHrProfile|null>(null),[effectiveMonth,setEffectiveMonth]=useState(today),[settings,setSettings]=useState<PayrollSettings>(()=>payrollSettingsForMonth(undefined,today())),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{onDirtyChange(!!draft);return()=>onDirtyChange(false)},[draft,onDirtyChange]);
 function edit(id:string){const value=structuredClone(profiles.find(p=>p.employeeId===id)||{employeeId:id,version:0,effective:{}});setDraft(value);setEffectiveMonth(month);setSettings(payrollSettingsForMonth(value,month));setError('');}
 async function save(){if(!draft)return;setBusy(true);setError('');try{const saved=await saveProfile({...draft,effective:{...draft.effective,[effectiveMonth]:settings}});onProfiles([...profiles.filter(p=>p.employeeId!==saved.employeeId),saved]);setDraft(null);}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
 const rows=employees.map(employee=>{
  try{return {employee,result:calculatePayroll(employee,month,notices,profiles.find(p=>p.employeeId===employee.id))}}
  catch(e){return {employee,result:{status:'missing' as const,net:null,gross:null,forecast:true,issues:[(e as Error).message]}}}
 }).filter(r=>r.result.status!=='inactive');
 const total=rows.some(r=>r.result.net===null)?null:rows.reduce((s,r)=>s+(r.result.net||0),0);
 return <section className="hr-panel"><header className="hr-toolbar"><h2>급여대장</h2><label>지급 월<input type="month" min={calendarMinimumMonth} value={month} disabled={!!draft} onChange={e=>setMonth(e.target.value)} /></label></header>
 {error&&!draft&&<p role="alert" className="hr-error">{error}</p>}
 {draft&&<HrDialog title={`${employees.find(e=>e.id===draft.employeeId)?.name} 설정`} close={()=>{if(!busy)setDraft(null);}}><p>설정 적용 시작 월부터 반영됩니다. 비과세는 기본급에 포함된 금액입니다.</p><div className="hr-profile-fields">
 <label>정확한 입사일<input type="date" value={draft.hireDate||''} onChange={e=>setDraft({...draft,hireDate:e.target.value||undefined})}/></label>
 <label>실제 마지막 근무일<input type="date" value={draft.lastWorkingDate||''} onChange={e=>setDraft({...draft,lastWorkingDate:e.target.value||null})}/><small>예정 퇴사일을 임의로 넣지 마세요.</small></label>
 <label>설정 적용 시작 월<input type="month" min={calendarMinimumMonth} value={effectiveMonth} onChange={e=>{setEffectiveMonth(e.target.value);if(e.target.value)setSettings(payrollSettingsForMonth(draft,e.target.value))}}/></label>
 {([['mealExempt','식대 비과세 (원)'],['childcareExempt','육아 비과세 (원)'],['dependents','본인 포함 공제 가족 수'],['eligibleChildren','8~20세 공제 대상 자녀 수']] as const).map(([key,label])=><label key={key}>{label}<input type="number" min={key==='dependents'?1:0} step="1" value={settings[key]} onFocus={e=>e.currentTarget.select()} onChange={e=>setSettings({...settings,[key]:Number(e.target.value)})}/></label>)}</div>{error&&<p role="alert" className="hr-error">{error}</p>}<div className="hr-actions"><button disabled={busy} className="ghost" onClick={()=>setDraft(null)}>취소</button><button disabled={busy} className="primary" onClick={()=>void save()}>{busy?'저장 중…':'설정 저장'}</button></div></HrDialog>}
 <div className="hr-table-scroll"><table className="hr-payroll">
  <thead><tr><th rowSpan={2}>직원</th><th rowSpan={2}>기본급</th><th colSpan={7}>공제내역</th><th rowSpan={2}>실지급액</th><th rowSpan={2}>회사 보험료</th><th rowSpan={2}>상태</th><th rowSpan={2}>설정</th></tr><tr><th>건강보험</th><th>장기요양</th><th>국민연금</th><th>고용보험</th><th>소득세</th><th>지방소득세</th><th>공제 합계</th></tr></thead>
  <tbody>{rows.map(({employee,result:r})=><tr key={employee.id}>
   <th>{employee.name}</th><td>{money(r.gross)}</td>
   {(['employeeHealth','employeeCare','employeePension','employeeEmployment'] as const).map((field,i)=>{const type=(['health','health','pension','employment'] as const)[i];return <td key={field}>{money('contributions'in r&&r.contributions&&!r.missingTypes?.includes(type)?r.contributions[field]:null)}</td>})}
   <td>{money('incomeTax'in r?r.incomeTax:null)}</td><td>{money('localTax'in r?r.localTax:null)}</td><td>{money(r.net===null||r.gross==null?null:r.gross-r.net)}</td><td className="hr-net-pay">{money(r.net)}</td>
   <td>{money('employerInsurance'in r?r.employerInsurance:null)}</td>
   <td className="hr-status">{r.issues.length?r.issues.join(' · '):r.forecast?<span title="급여·비과세와 확인된 요율로 계산한 예상액입니다. 미고지 고용·산재는 다음 달 계획에 이월하며 이후 월은 정상 월 금액을 사용합니다. 실제 고지 등록 시 해당 금액을 우선합니다.">{'insuranceForecastMonths'in r&&r.insuranceForecastMonths&&r.insuranceForecastMonths.length>1?'예상 · 미고지 이월':'예상'}</span>:''}</td>
   <td><button disabled={!!draft} className="ghost" onClick={()=>edit(employee.id)}>설정</button></td>
  </tr>)}</tbody>
  <tfoot><tr><th colSpan={9}>실지급 합계</th><td>{money(total)}</td><td colSpan={3}/></tr></tfoot>
 </table></div></section>;
}
