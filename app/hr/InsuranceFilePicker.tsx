"use client";
import {useId} from 'react';
import './insurance-workflow.css';
export default function InsuranceFilePicker({kind,busy,onFiles}:{kind:'excel'|'pdf';busy:boolean;onFiles:(files:File[])=>void}){
 const id=useId(),excel=kind==='excel';
 return <div className="hr-toolbar hr-upload-toolbar"><label htmlFor={id} className={`hr-file-button hr-bulk-upload ${busy?'is-disabled':''}`}>{busy?'파일 처리 중…':`${excel?'Excel':'PDF'} 여러 파일 일괄 업로드`}<input id={id} type="file" multiple accept={excel?'.xlsx,.xls,.csv':'application/pdf,.pdf'} aria-label={excel?'보험 금액 Excel 일괄 업로드':'증빙 PDF 일괄 업로드'} aria-describedby={`${id}-hint`} disabled={busy} onChange={e=>{onFiles(Array.from(e.target.files||[]));e.target.value='';}}/></label><span id={`${id}-hint`}>{excel?'CSV·XLS·XLSX':'PDF'} · 최대 60개 · 총 100MB</span></div>;
}
