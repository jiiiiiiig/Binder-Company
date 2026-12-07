"use client";
import { useEffect,useId,useLayoutEffect,useRef,useState,type ReactNode } from 'react';
import type { BinderAccessRole } from '../access-control';
import { environment } from '../runtime-environment';
import { replaceControlCharacters } from '../text-safety.ts';
import { useScopedState } from "../ui/useScopedState";
import { connectedEvidenceArchive } from './connected-evidence-archive';
import { downloadBytes } from './download';
import { canManageHr,participatingEmployeeIds } from './evidence';
import { evidenceMonthsInRange,normalizeEvidenceMonths } from './evidence-batch';
import { selectEvidenceFiles } from './evidence-selection';
import { evidenceArchiveName,evidenceFileLabels } from './evidence-zip';
import './hr.css';
import HrDialog from './HrDialog';
import { INSURANCE_TYPES,insuranceLabels,type InsuranceType } from './insurance';
import InsuranceFilePicker from './InsuranceFilePicker';
import type { LaborEmployee,LaborProject } from './labor-engine';
import type { InsuranceNameLink } from './name-links';
import { evidenceMapping,EvidenceSession,maskEvidenceOriginal,prepareEvidenceOriginal,type EvidenceOriginal } from './pdf-evidence-browser';
import { requireCurrentInsuranceReader } from './reader-version';
import { runUploadQueue,type UploadResult } from './upload-queue';

type Props={role:BinderAccessRole;project?:LaborProject&{alias:string};projectControl?:(disabled:boolean)=>ReactNode;employees:(LaborEmployee&{name:string})[];months:string[];originals:EvidenceSession;nameLinks:InsuranceNameLink[];sourceRevision:number;onOriginalsChanged:()=>void};
const monthLabel=(m:string)=>`${m.slice(0,4)}년 ${Number(m.slice(5))}월`;
const safeName=(name:string)=>replaceControlCharacters(name.replace(/[\\/:*?"<>|]/g, '_'), '_').trim()||'과제';
type Metadata={name:string;month:string;type:InsuranceType;conflict:boolean;reuse:boolean};
export default function EvidencePanel({role,project,projectControl,employees,months,originals,nameLinks,sourceRevision,onOriginalsChanged}:Props){
 const entries=originals.entries(),available=normalizeEvidenceMonths(entries.map(f=>f.month)),monthsKey=available.join(','),monthGroupId=useId();
 const [selected,setSelected]=useScopedState<string[]>(monthsKey,()=>available,previous=>previous.filter(m=>available.includes(m))),[start,setStart]=useScopedState(monthsKey,()=>available[0]||'',previous=>available.includes(previous)?previous:available[0]||''),[end,setEnd]=useScopedState(monthsKey,()=>available.at(-1)||'',previous=>available.includes(previous)?previous:available.at(-1)||'');
 const [busy,setBusy]=useState(false),[error,setError]=useScopedState(project?.id,()=>'' ),[message,setMessage]=useScopedState(project?.id,()=>'' ),[progress,setProgress]=useState('');
 const [metadata,setMetadata]=useState<Metadata|null>(null),[results,setResults]=useState<UploadResult[]>([]);
 const metadataResolve=useRef<((choice:(Metadata&{action:'apply'|'skip'|'stop'})|null)=>void)|null>(null);
 const mounted=useRef(true),running=useRef(false),abort=useRef<AbortController|null>(null),generation=useRef(0);
 // This cancellation key contains no amount notices or Excel source hashes.
 const contextKey=JSON.stringify({role,project,employees:employees.map(e=>({id:e.id,name:e.name,joined:e.joined,left:e.left})),nameLinks,projectMonths:months});
 const current=useRef(contextKey);useLayoutEffect(()=>{current.current=contextKey;},[contextKey]);
 useEffect(()=>{const lifetime=generation;mounted.current=true;return()=>{mounted.current=false;lifetime.current++;abort.current?.abort();metadataResolve.current?.(null);};},[]);
 void sourceRevision;
 if(!canManageHr(role))return null;
 const {chosen,files,outsidePeriod}=selectEvidenceFiles(entries,selected,project?months:null);
 function decideMetadata(action:'apply'|'skip'|'stop'){const resolve=metadataResolve.current;if(!resolve||!metadata)return;metadataResolve.current=null;setMetadata(null);resolve({...metadata,action});}
 async function exportFiles(list:EvidenceOriginal[],verify:()=>void,isCurrent:()=>boolean){
  if(!project)throw new Error('제출할 과제를 선택해주세요.');const target=project;
  const mask=async(file:EvidenceOriginal)=>{verify();const ids=participatingEmployeeIds(target,employees,file.month);if(!ids.length)throw new Error(`${monthLabel(file.month)} 참여인력이 없습니다.`);const bytes=await maskEvidenceOriginal(file,evidenceMapping(file,employees,nameLinks),ids);verify();return bytes;};
  if(list.length===1){const bytes=await mask(list[0]);try{verify();downloadBytes(bytes,`${safeName(target.alias)} ${list[0].month} ${evidenceFileLabels[list[0].type]} 마스킹.pdf`,'application/pdf');}finally{bytes.fill(0);}}
  else{const bytes=await connectedEvidenceArchive({files:list,isCurrent,mask,progress:(index,total,file)=>setProgress(`${monthLabel(file.month)} ${insuranceLabels[file.type]} · ${index}/${total}`)});try{verify();downloadBytes(bytes,evidenceArchiveName(target.alias),'application/zip');}finally{bytes.fill(0);}}
 }
 async function attach(files:File[]){
  if(!files.length||running.current)return;
  if(files.length>60||files.reduce((n,f)=>n+f.size,0)>100*1024*1024){setError('PDF는 한 번에 60개·총 100MB 이하로 선택해주세요.');return;}
  running.current=true;setBusy(true);setError('');setMessage('');setResults([]);setProgress('직원 이름과 표 경계 확인 중…');
  const key=contextKey,ticket=++generation.current,controller=new AbortController();abort.current=controller;
  const isCurrent=()=>mounted.current&&current.current===key&&generation.current===ticket&&!controller.signal.aborted;
  const verify=()=>{if(!isCurrent())throw new Error('과제·참여인력 또는 로그인 상태가 바뀌었습니다. 다시 선택해주세요.');};
  const connected:EvidenceOriginal[]=[],seen=new Map<string,string>();const fallback:{month?:string;type?:InsuranceType}={};
  try{
   await requireCurrentInsuranceReader(environment);verify();
   const completed=await runUploadQueue(files,async file=>{
    let prepared:Awaited<ReturnType<typeof prepareEvidenceOriginal>>|undefined,retained=false;
    try{
     prepared=await prepareEvidenceOriginal(file,controller.signal);verify();const detected=prepared.metadata;
     let month=detected.month||(!detected.monthConflict?fallback.month:undefined),type=detected.type||fallback.type;
     if(!month||!type){setMetadata({name:file.name,month:month||'',type:type||'health',conflict:detected.monthConflict,reuse:false});const choice=await new Promise<(Metadata&{action:'apply'|'skip'|'stop'})|null>(resolve=>{metadataResolve.current=resolve;});
      if(!choice||choice.action==='stop'){controller.abort();return 'stopped';}verify();if(choice.action==='skip')return 'skipped';month=choice.month;type=choice.type;if(choice.reuse){if(!detected.month&&!detected.monthConflict)fallback.month=month;if(!detected.type)fallback.type=type;}
     }
     const cell=month+':'+type;if(seen.has(cell)){if(seen.get(cell)===prepared.hash)return 'kept';throw new Error('같은 월·보험의 서로 다른 PDF가 함께 선택됐습니다. 먼저 연결한 파일을 유지했습니다.');}
     const original:EvidenceOriginal={hash:prepared.hash,bytes:prepared.bytes,layout:prepared.layout,month,type};originals.put(original);retained=true;seen.set(cell,prepared.hash);connected.push(original);return 'linked';
    }finally{if(prepared&&!retained)prepared.bytes.fill(0);}
   },()=>!isCurrent(),index=>{if(isCurrent())setProgress(`PDF ${index+1}/${files.length} · ${files[index].name}`);});
   if(mounted.current){setResults(completed);onOriginalsChanged();}verify();
   const selectedMonths=normalizeEvidenceMonths(connected.map(f=>f.month));if(selectedMonths.length)setSelected(selectedMonths);
   verify();const failures=completed.filter(r=>r.outcome==='failed').length;setMessage(`PDF ${connected.length}개 연결 완료${failures?` · 실패 ${failures}개`:''}. 아래에서 월과 제출할 과제를 선택해 내려받으세요.`);
  }catch(e){if(mounted.current&&current.current===key)setError(e instanceof Error?e.message:'PDF 마스킹을 완료하지 못했습니다.');}
  finally{metadataResolve.current=null;abort.current=null;running.current=false;if(mounted.current){setBusy(false);setMetadata(null);setProgress('');}}
 }
 async function download(){
  if(running.current||!project||!files.length)return;running.current=true;setBusy(true);setError('');setMessage('');
  const key=contextKey,ticket=++generation.current,sessionRevision=originals.revision();
  const verify=()=>{if(!mounted.current||current.current!==key||ticket!==generation.current||sessionRevision!==originals.revision())throw new Error('과제·참여인력 또는 PDF 연결이 바뀌었습니다. 다시 내려받아주세요.');};
  try{
   await requireCurrentInsuranceReader(environment);verify();
   await exportFiles(files,verify,()=>mounted.current&&current.current===key&&ticket===generation.current&&sessionRevision===originals.revision());
   setMessage(`마스킹 PDF ${files.length}개를 내려받았습니다.`);
  }catch(e){if(mounted.current&&current.current===key)setError(e instanceof Error?e.message:'PDF 마스킹을 완료하지 못했습니다.');}
  finally{running.current=false;if(mounted.current){setBusy(false);setProgress('');}}
 }
 return <section className="hr-evidence hr-evidence-workflow" aria-label="PDF 증빙 마스킹">
  <div className="hr-evidence-upload"><h3>PDF 업로드</h3><p className="hr-bulk-guide">여러 월·보험의 PDF를 한 번에 선택하세요. 이름과 표 경계로 참여인력의 행을 남기며 금액은 읽지 않습니다.</p><InsuranceFilePicker kind="pdf" busy={busy} onFiles={files=>{void attach(files);}}/><p className="hr-evidence-privacy">원본은 서버로 보내지 않고 이 탭에만 보관합니다. 새로고침하면 다시 선택해야 합니다.</p></div>
  {error&&<p role="alert" className="hr-error">{error}</p>}{message&&<p role="status" className="hr-message">{message}</p>}{progress&&<p role="status">{progress}</p>}
  {results.some(r=>r.outcome==='failed')&&<details open><summary>PDF 처리 실패 · {results.filter(r=>r.outcome==='failed').length}개</summary><ul>{results.filter(r=>r.outcome==='failed').map((r,i)=><li key={i}>{r.name} · 실패{r.error?` · ${r.error}`:''}</li>)}</ul></details>}
  <div className="hr-evidence-selection"><div className="hr-evidence-selection-heading"><h3>다운로드할 월</h3><span>{entries.length}개 연결 · {chosen.length}개월 선택</span></div><div className="hr-evidence-selection-tools"><div className="hr-evidence-select-all"><button className="ghost" disabled={busy||!available.length} aria-controls={monthGroupId} aria-pressed={!!available.length&&chosen.length===available.length} onClick={()=>setSelected(available)}>전체 선택</button><button className="ghost" disabled={busy||!chosen.length} aria-controls={monthGroupId} onClick={()=>setSelected([])}>선택 해제</button></div><div className="hr-evidence-period"><label>시작 월<select aria-label="증빙 시작 월" value={start} disabled={busy||!available.length} onChange={e=>setStart(e.target.value)}>{available.map(m=><option key={m} value={m}>{monthLabel(m)}</option>)}</select></label><span aria-hidden="true">–</span><label>종료 월<select aria-label="증빙 종료 월" value={end} disabled={busy||!available.length} onChange={e=>setEnd(e.target.value)}>{available.map(m=><option key={m} value={m}>{monthLabel(m)}</option>)}</select></label><button className="ghost" disabled={busy||!available.length||!start||!end} onClick={()=>{try{setSelected(evidenceMonthsInRange(available,start,end));setError('');}catch(e){setError((e as Error).message);}}}>기간 선택</button></div></div><fieldset id={monthGroupId} className="hr-evidence-months" disabled={busy}><legend className="hr-visually-hidden">다운로드할 월 선택</legend>{available.length?<div>{available.map(m=><label key={m} className={chosen.includes(m)?'is-selected':''}><input type="checkbox" aria-label={`${monthLabel(m)} PDF 선택`} checked={chosen.includes(m)} onChange={()=>setSelected(chosen.includes(m)?chosen.filter(v=>v!==m):[...chosen,m])}/><span>{monthLabel(m)}</span><small>PDF {entries.filter(f=>f.month===m).length}개</small></label>)}</div>:<p className="hr-evidence-empty">PDF를 업로드하면 선택할 월이 표시됩니다.</p>}</fieldset></div>
  {metadata&&<HrDialog title="PDF 고지 월·보험 종류 확인" close={()=>decideMetadata('stop')}><p>{metadata.name}</p><p>{metadata.conflict?'고지 월 표시가 서로 다릅니다. 적용할 월을 확인해주세요.':'구분되지 않은 정보만 확인합니다. 금액은 읽거나 등록하지 않습니다.'}</p><label>고지 월<input type="month" aria-label="확인할 PDF 고지 월" value={metadata.month} onChange={e=>setMetadata(previous=>previous?{...previous,month:e.target.value}:null)}/></label><label>보험 종류<select aria-label="확인할 PDF 보험 종류" value={metadata.type} onChange={e=>setMetadata(previous=>previous?{...previous,type:e.target.value as InsuranceType}:null)}>{INSURANCE_TYPES.map(t=><option key={t} value={t}>{insuranceLabels[t]}</option>)}</select></label>{!metadata.conflict&&<label><input type="checkbox" checked={metadata.reuse} onChange={e=>setMetadata(previous=>previous?{...previous,reuse:e.target.checked}:null)}/>구분되지 않는 나머지 PDF에도 이 설정 사용</label>}<div className="hr-actions"><button className="ghost" onClick={()=>decideMetadata('stop')}>전체 중단</button><button className="ghost" onClick={()=>decideMetadata('skip')}>이 파일 건너뛰기</button><button className="primary" disabled={!/^\d{4}-(0[1-9]|1[0-2])$/.test(metadata.month)} onClick={()=>decideMetadata('apply')}>이 설정으로 계속</button></div></HrDialog>}
  <div className="hr-evidence-export"><div className="hr-evidence-export-row">{projectControl?projectControl(busy):<div className="hr-evidence-fixed-project"><span>제출할 과제</span><strong>{project?.alias||'과제를 선택해주세요'}</strong></div>}<button className="primary" disabled={busy||!project||!files.length} onClick={()=>void download()}>{busy?'처리 중…':files.length>1?'마스킹 ZIP 다운로드':'마스킹 PDF 다운로드'}</button></div><p className="hr-evidence-export-hint">{!project?'제출할 과제를 선택해주세요.':!chosen.length?'다운로드할 월을 선택해주세요.':!files.length?'선택한 월에 이 과제의 기간에 해당하는 PDF가 없습니다.':`${chosen.length}개월 선택 · PDF ${files.length}개 · ${project.alias} 참여인력 기준`}{project&&outsidePeriod>0?` · 과제 기간 밖 PDF ${outsidePeriod}개 제외`:''}</p></div>
 </section>;
}
