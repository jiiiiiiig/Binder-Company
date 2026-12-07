"use client";
import {useState} from 'react';
import {researcherData} from './researcher-data';
import {researcherFilename} from './researcher-filename';
import {formatResearcherWarnings} from './researcher-warnings';
import {downloadBytes} from './pdf-browser';
import type {InsuranceNotice} from './insurance';
import type {EmployeeHrProfile} from './payroll';
import type {LaborEmployee,LaborProject} from './labor-engine';
import type {InsuranceIdentityIssue} from './name-links';
import './hr.css';

export default function ResearcherPanel({project,phase,employees,notices,profiles,unsaved,dataPending=false,identityIssues=[]}:{
 project:LaborProject&{alias:string};phase:{start:string;end:string;label:string};
 employees:(LaborEmployee&{name:string})[];notices:InsuranceNotice[];profiles:EmployeeHrProfile[];unsaved:boolean;dataPending?:boolean;
 identityIssues?:InsuranceIdentityIssue[];
}){
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[issues,setIssues]=useState<string[]>([]);
 async function download(final:boolean){
   setBusy(true);setError('');setMessage('');setIssues([]);
  try{
   if(unsaved)throw new Error('현재 페이지의 변경사항을 먼저 저장해주세요.');
   if(dataPending)throw new Error('보험·급여자료를 확인한 뒤 내려받을 수 있습니다. 잠시 후 다시 확인해주세요.');
   const conflicted=identityIssues.filter(issue=>issue.month>=phase.start&&issue.month<=phase.end&&issue.affectedEmployeeIds?.some(id=>project.allocations.some(allocation=>allocation.employeeId===id)));
   if(conflicted.length)throw new Error(`보험내역 업로드 화면에서 이름 연결 충돌을 먼저 확인해주세요. ${conflicted.map(issue=>`${issue.month} ${issue.documentName}`).join(' / ')}`);
   const data=researcherData({project,phase,employees,notices,profiles,final,asOfDate:new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Seoul'})});
    setIssues(data.issues);
   const response=await fetch('/templates/researcher-clean.xlsx?v=20261029-excel-fix');if(!response.ok)throw new Error('양식을 불러오지 못했습니다.');
   const {researcherWorkbook}=await import('./researcher-xlsx');
   const bytes=researcherWorkbook(new Uint8Array(await response.arrayBuffer()),data);
   const name=researcherFilename(project.alias,phase.start);
   downloadBytes(bytes,name,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
   const warningMessage=formatResearcherWarnings(data.warnings);
   setMessage(`${final?'최종본':'예상·검토본'}을 생성했습니다.${data.issues.length?' 확인 필요 항목은 금액 대신 표시했습니다.':''}${warningMessage?'\n'+warningMessage:''}`);
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 return <details className="hr-evidence"><summary>연차별 참여연구원현황표 다운로드</summary>
  <p className="hr-notice">선택한 {phase.label} ({phase.start}~{phase.end}) · 기본양식에 확정값은 초록색, 예측값은 흰색, 미참여 월은 회색 빈칸으로 표시합니다. 참여율 0%인 참여 월도 급여·보험 정보는 작성됩니다. RCMS 집행액은 집행완료 체크와 관계없이 참여율 계산액 전부를 반영합니다. 예상액·누락 자료가 있으면 최종본을 만들 수 없습니다.</p>
  {project.laborMethod!=='actual-insurance'&&<p className="hr-notice">{project.multiplier?'1.1배 과제: 실제 회사 보험료와 직원별 자격에 따른 퇴직급여를 한도액에 포함합니다. RCMS 지급액은 급여×1.1×참여율에서 천원 미만 절사하며 퇴직급여를 중복 가산하지 않습니다.':'1배 과제: 보험료는 등록 내역대로 표시하며, 한도액은 급여만 사용하고 RCMS 지급액은 기존 천원 미만 절사 금액입니다.'} 한도액과 지급액을 구분하며 기존 양식 문구는 유지합니다.</p>}
  {unsaved&&<p>현재 페이지를 저장한 뒤 내려받을 수 있습니다.</p>}
  {dataPending&&<p role="status">보험·급여자료를 확인한 뒤 내려받을 수 있습니다.</p>}
  {error&&<p role="alert" className="hr-error">{error}</p>}{message&&<p role="status" style={{whiteSpace:'pre-line'}}>{message}</p>}
   {!!issues.length&&<details open className="hr-error"><summary>확인 필요한 직원·월·항목 {issues.length}건</summary><ul>{issues.map(issue=><li key={issue}>{issue}</li>)}</ul></details>}
  <div className="hr-actions"><button className="ghost" disabled={busy||unsaved||dataPending} onClick={()=>void download(false)}>예상·검토본 Excel</button><button className="primary" disabled={busy||unsaved||dataPending} onClick={()=>void download(true)}>{busy?'생성 중…':'최종본 Excel'}</button></div>
 </details>;
}
