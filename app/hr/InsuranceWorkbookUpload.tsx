"use client";
import { useEffect,useRef,useState } from 'react';
import { environment,timelineStartYear } from '../runtime-environment';
import HrDialog from './HrDialog';
import { compareNotices,contributionTotals,INSURANCE_TYPES,insuranceLabels,splitNoticeAmounts,type InsuranceNotice,type InsuranceType } from './insurance';
import { inspectInsuranceWorkbook,noticeFromWorkbook,parseInsuranceSheets } from './insurance-workbook';
import InsuranceFilePicker from './InsuranceFilePicker';
import { requireCurrentInsuranceReader } from './reader-version';
import { loadInsurance,loadInsuranceNameLinks,saveInsurance } from './store';
import { runUploadQueue,type UploadResult } from './upload-queue';
import { priorRetirementMatcher,type WorkbookEmployee } from './workbook-employees';
import { detectWorkbookMetadata } from './workbook-metadata';
import { registerWorkbook,type WorkbookDecision,type WorkbookReview } from './workbook-registration';
const defaultRepository={load:loadInsurance,loadNames:loadInsuranceNameLinks,save:saveInsurance};
type Metadata={fileName:string;month:string;type:InsuranceType;unknownMonth:boolean;unknownType:boolean;conflict:boolean;reuse:boolean};
type MetadataChoice={action:'apply'|'skip'|'stop';month:string;type:InsuranceType;reuse:boolean};
const won=(n:number)=>n.toLocaleString('ko-KR')+'원';
export default function InsuranceWorkbookUpload({employees,months,onNotices,onDirtyChange,repository=defaultRepository}:{employees:WorkbookEmployee[];months:string[];onNotices:(notices:InsuranceNotice[])=>void;onDirtyChange:(dirty:boolean)=>void;repository?:typeof defaultRepository}){
 const current=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Seoul'}).slice(0,7);
 const defaultMonth=months.includes(current)?current:months.at(-1)||'';
 const [busy,setBusy]=useState(false),[draft,setDraft]=useState<WorkbookReview|null>(null),[metadata,setMetadata]=useState<Metadata|null>(null),[error,setError]=useState(''),[message,setMessage]=useState('');
 const [progress,setProgress]=useState<{name:string;index:number;total:number}|null>(null),[results,setResults]=useState<UploadResult[]>([]);
 const active=useRef(true),running=useRef(false),stopped=useRef(false),resolveReview=useRef<((choice:WorkbookDecision)=>void)|null>(null),resolveMetadata=useRef<((choice:MetadataChoice)=>void)|null>(null);
 useEffect(()=>{active.current=true;return()=>{active.current=false;stopped.current=true;resolveReview.current?.({action:'stop',mapping:{}});resolveMetadata.current?.({action:'stop',month:'',type:'health',reuse:false});};},[]);
 const hasReview=!!draft,hasMetadata=!!metadata;
 useEffect(()=>{onDirtyChange(busy||hasReview||hasMetadata);return()=>onDirtyChange(false);},[busy,hasReview,hasMetadata,onDirtyChange]);
 const isActive=()=>active.current&&!stopped.current;
 function decide(action:WorkbookDecision['action']){const resolve=resolveReview.current;if(!resolve)return;resolveReview.current=null;setDraft(null);resolve({action,mapping:draft?.mapping||{}});}
 function decideMetadata(action:MetadataChoice['action']){const resolve=resolveMetadata.current;if(!resolve||!metadata)return;resolveMetadata.current=null;setMetadata(null);resolve({action,month:metadata.month,type:metadata.type,reuse:metadata.reuse});}
 function stop(){stopped.current=true;decide('stop');decideMetadata('stop');setMessage('현재 요청 결과를 확인한 뒤 나머지 파일 처리를 중단합니다. 저장된 내역은 유지됩니다.');}
 async function upload(files:File[]){
  if(!files.length||running.current)return;
  if(files.length>60||files.reduce((n,f)=>n+f.size,0)>100*1024*1024){setError('한 번에 60개·총 100MB 이하로 선택해주세요.');return;}
  running.current=true;stopped.current=false;setBusy(true);setError('');setMessage('');setResults([]);
  const fallback:{month?:string;type?:InsuranceType}={};
  try{
   await requireCurrentInsuranceReader(environment);
   const completed=await runUploadQueue(files,async file=>{
    const inspected=await inspectInsuranceWorkbook(file);if(!isActive())return 'stopped';
    const detected=detectWorkbookMetadata(inspected.sheets,file.name);
    let selectedMonth=detected.month||(!detected.monthConflict?fallback.month:undefined),selectedType=detected.type||fallback.type;
    if(selectedMonth&&selectedMonth<`${timelineStartYear}-01`)throw new Error(`${timelineStartYear}년 이후의 고지 파일을 선택해주세요. 기존 자료는 변경하지 않았습니다.`);
    if(!selectedMonth||!selectedType){
     const value:Metadata={fileName:file.name,month:selectedMonth||defaultMonth,type:selectedType||'health',unknownMonth:!detected.month,unknownType:!detected.type,conflict:detected.monthConflict,reuse:false};
     setMetadata(value);const choice=await new Promise<MetadataChoice>(resolve=>{resolveMetadata.current=resolve;});
     if(choice.action==='stop'||!isActive())return 'stopped';if(choice.action==='skip')return 'skipped';
     selectedMonth=choice.month;selectedType=choice.type;
     if(choice.reuse){if(value.unknownMonth&&!value.conflict)fallback.month=choice.month;if(value.unknownType)fallback.type=choice.type;}
    }
    if(selectedMonth<`${timelineStartYear}-01`)throw new Error(`${timelineStartYear}년 이후 고지 월을 선택해주세요.`);
    const initialLinks=await repository.loadNames();if(!isActive())return 'stopped';
    const workbook={...parseInsuranceSheets(inspected.sheets,selectedMonth,selectedType,{skipName:priorRetirementMatcher(selectedMonth,employees,initialLinks)}),hash:inspected.hash};
    return registerWorkbook({workbook,employees,repository,initialLinks,active:isActive,onNotices,review:value=>{if(!isActive())return Promise.resolve({action:'stop',mapping:{}});setDraft(value);return new Promise(resolve=>{resolveReview.current=resolve;});}});
   },()=>!isActive(),index=>{if(active.current)setProgress({index:index+1,total:files.length,name:files[index].name});});
   if(active.current){setResults(completed);const count=(kind:string)=>completed.filter(r=>r.outcome===kind).length;setMessage(`${stopped.current?'처리 중단':'일괄 처리 완료'} · 금액 저장 ${count('saved')}개 · 기존 유지 ${count('kept')}개 · 건너뜀 ${count('skipped')}개${count('failed')?` · 실패 ${count('failed')}개`:''}`);}
   if(completed.some(r=>r.outcome==='saved'))dispatchEvent(new Event('binder-hr-refresh'));
  }catch(e){if(active.current)setError(e instanceof Error?e.message:'Excel 일괄 처리를 완료하지 못했습니다.');}
  finally{running.current=false;resolveReview.current=null;resolveMetadata.current=null;if(active.current){setBusy(false);setDraft(null);setMetadata(null);setProgress(null);}}
 }
 let next:InsuranceNotice|null=null,validation='';if(draft&&draft.workbook.people.every(p=>!!draft.mapping[p.key]))try{next=noticeFromWorkbook(draft.workbook,draft.mapping,employees,(draft.previous?.version||0)+1,draft.previous);}catch(e){validation=e instanceof Error?e.message:'직원 연결을 확인해주세요.';}
 const changes=next?compareNotices(draft?.previous||null,next):[];
 const failures=results.filter(result=>result.outcome==='failed');
 return <>
  <InsuranceFilePicker kind="excel" busy={busy} onFiles={files=>{void upload(files);}}/>
  <p className="hr-notice">CSV·XLS·XLSX를 함께 여러 개 선택하세요. 파일명의 건강·연금·고용·산재로 보험 종류를 구분하며, 보험명이 없을 때 표 머리글을 확인합니다. 뒤 숫자의 연도와 관계없이 같은 보험명 규칙을 적용합니다. 고지 월·직원 연결·기존 금액 중 확인이 필요한 내용만 표시합니다. 금액 빈칸은 0원, 빈 행은 건너뛰며 기존 다음 달 계산 규칙을 유지합니다. 원본은 서버로 보내지 않습니다.</p>
  {progress&&<div className="hr-upload-progress" role="status"><span>{progress.index}/{progress.total} · {progress.name}</span><button className="ghost" onClick={stop}>전체 중단</button></div>}
  {error&&<p role="alert" className="hr-error">{error}</p>}{message&&<p role="status" className="hr-message">{message}</p>}
  {!!failures.length&&<details open><summary>Excel 처리 실패 · {failures.length}개</summary><ul>{failures.map((r,i)=><li key={i}>{r.name} · 실패{r.error?` · ${r.error}`:''}</li>)}</ul></details>}
  {metadata&&<HrDialog title={metadata.unknownType?(metadata.unknownMonth?'파일의 고지 월·보험 종류 확인':'파일의 보험 종류 확인'):'파일의 고지 월 확인'} close={()=>decideMetadata('stop')}><p>{metadata.fileName}</p><p>{metadata.conflict?'파일명과 문서의 고지 월 표시가 다릅니다. 적용할 월을 확인해주세요.':'자동 구분되지 않은 정보만 확인해주세요.'}</p><div className="hr-evidence-range">{metadata.unknownMonth?<label>고지 월<input type="month" min={`${timelineStartYear}-01`} aria-label="확인할 Excel 고지 월" value={metadata.month} onChange={e=>setMetadata(previous=>previous?{...previous,month:e.target.value}:null)}/></label>:<p>고지 월: {metadata.month} · 자동 구분</p>}{metadata.unknownType?<label>보험 종류<select aria-label="확인할 Excel 보험 종류" value={metadata.type} onChange={e=>setMetadata(previous=>previous?{...previous,type:e.target.value as InsuranceType}:null)}>{INSURANCE_TYPES.map(t=><option key={t} value={t}>{insuranceLabels[t]}</option>)}</select></label>:<p>보험 종류: {insuranceLabels[metadata.type]} · 자동 구분</p>}</div>{!metadata.conflict&&<label><input type="checkbox" checked={metadata.reuse} onChange={e=>setMetadata(previous=>previous?{...previous,reuse:e.target.checked}:null)}/>구분되지 않는 나머지 파일에도 이 설정 사용</label>}<div className="hr-actions"><button className="ghost" onClick={()=>decideMetadata('stop')}>전체 중단</button><button className="ghost" onClick={()=>decideMetadata('skip')}>이 파일 건너뛰기</button><button className="primary" disabled={!/^\d{4}-(0[1-9]|1[0-2])$/.test(metadata.month)} onClick={()=>decideMetadata('apply')}>이 설정으로 계속</button></div></HrDialog>}
  {draft&&<HrDialog title="Excel 보험 금액 확인" close={()=>decide('stop')}><p>{progress?.name} · {draft.workbook.month} · {insuranceLabels[draft.workbook.type]}</p><p className="hr-notice">{draft.reason==='concurrent'?'다른 사용자의 최신 저장값으로 다시 확인합니다. ':''}읽은 열: {draft.workbook.columns.join(' + ')}<br/>확인한 직원 연결은 다음 파일에서도 재사용합니다. 개인 부담금 열이 없는 파일은 기존 개인 부담금을 보존합니다.</p>{!!draft.workbook.skippedUnnamed&&<p>이름 없는 {draft.workbook.skippedUnnamed}행은 건너뛰고 빠진 기존 직원 금액을 보존합니다.</p>}
   <div className="hr-table-scroll"><table><thead><tr><th>문서 이름</th><th>Binder 직원</th><th>회사 부담금</th></tr></thead><tbody>{draft.workbook.people.map(person=><tr key={person.key}><th>{person.name}</th><td><select aria-label={`${person.name} Excel 직원 연결`} value={draft.mapping[person.key]||''} onChange={e=>setDraft({...draft,mapping:{...draft.mapping,[person.key]:e.target.value}})}><option value="">선택</option>{employees.map(e=><option key={e.id} value={e.id}>{e.name}</option>)}<option value="excluded">해당 없음 · 제외</option></select></td><td>{won(contributionTotals(splitNoticeAmounts(person.source).amounts).employer)}</td></tr>)}</tbody></table></div>
   {validation&&<p role="alert" className="hr-error">{validation}</p>}{next&&<p>변경 {changes.filter(c=>c.kind==='changed').length}명 · 신규 {changes.filter(c=>c.kind==='added').length}명 · 기존에만 있음 {changes.filter(c=>c.kind==='missing').length}명</p>}
   {!!changes.length&&<details open><summary>기존 내역과 달라지는 항목</summary><div className="hr-table-scroll"><table><thead><tr><th>직원</th><th>항목</th><th>기존</th><th>Excel</th></tr></thead><tbody>{changes.flatMap(c=>c.changes.map(field=><tr key={c.employeeId+field.field}><th>{c.employeeName}</th><td>{field.label}</td><td>{won(field.before??0)}</td><td>{field.after===null?'Excel에 없음':won(field.after)}</td></tr>))}</tbody></table></div></details>}
   <div className="hr-actions"><button className="ghost" onClick={()=>decide('stop')}>전체 중단</button><button className="ghost" onClick={()=>decide('skip')}>이 파일 기존 내역 유지</button><button className="primary" disabled={!next} onClick={()=>decide('apply')}>확인한 금액 등록하고 계속</button></div>
  </HrDialog>}
 </>;
}
