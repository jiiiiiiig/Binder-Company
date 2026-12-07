"use client";
import {useMemo} from 'react';
import Grid from '../TimelineGrid';
import {timelineMonths} from '../timeline';
import {timelineStartYear} from '../runtime-environment';
import {INSURANCE_TYPES,insuranceLabels,type InsuranceNotice} from './insurance';
import {canManageHr} from './evidence';
import type {BinderAccessRole} from '../access-control';
import './hr.css';
import InsuranceWorkbookUpload from './InsuranceWorkbookUpload';
import type {WorkbookEmployee} from './workbook-employees';

/** Do not guess the workbook layout. Existing normalized amounts remain intact. */
export default function InsurancePanel({role,notices,employees,onNotices,onDirtyChange}:{role:BinderAccessRole;notices:InsuranceNotice[];employees:WorkbookEmployee[];onNotices:(notices:InsuranceNotice[])=>void;onDirtyChange:(dirty:boolean)=>void}){
 const year=new Date().getFullYear();
 const months=useMemo(()=>[...new Set([...timelineMonths(year,timelineStartYear),...notices.map(n=>n.month).filter(month=>month>=`${timelineStartYear}-01`)])].sort(),[year,notices]);
 const saved=new Map(notices.map(n=>[n.type+':'+n.month,n]));
 if(!canManageHr(role))return null;
 return <section className="hr-panel" aria-label="Excel 보험 금액 등록">
  <header className="hr-toolbar"><div><h2>보험 금액 · Excel</h2><p>급여·인건비 계산에 사용하는 보험 금액</p></div></header>
  <InsuranceWorkbookUpload employees={employees} months={months} onNotices={onNotices} onDirtyChange={onDirtyChange}/>
  <Grid layoutKey="insurance" focusYear={year} monthKeys={months} heads={['보험',...months.map(month=>`${Number(month.slice(5))}월`)]}>
   {INSURANCE_TYPES.map(type=><tr key={type}><th className="sticky name timeline-sticky-first">{insuranceLabels[type]}</th>{months.map(month=>{const notice=saved.get(type+':'+month);return <td key={month}><span className={`hr-file-button hr-insurance-cell is-${notice?'amount':'empty'}`} title={notice?`직원 ${notice.entries.length}명 · 기존 등록 금액 보존`:'등록 내역 없음'}>{notice?'금액등록':'내역없음'}</span></td>;})}</tr>)}
  </Grid>
 </section>;
}
