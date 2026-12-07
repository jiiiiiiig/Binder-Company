"use client";

import {useState} from "react";
import {formatRevisionValue,revisionTargetKey} from "./workspace-revisions";
import type {PageVersion} from "./workspace-restore";

const dateFormat = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "medium",
});
const formatTime = (time:string) => Number.isFinite(Date.parse(time)) ? dateFormat.format(new Date(time)) : "일시 정보 없음";

export function RevisionButton({onClick}:{onClick:()=>void}){
  return <button type="button" className="revision-trigger" onClick={onClick}>수정 이력</button>;
}

type Props = {
  versions:PageVersion[];
  title:string;
  selected:PageVersion|null;
  onSelect:(id:string)=>void;
  onClose:()=>void;
  onOpenSummary:()=>void;
  canEdit:boolean;
  canRestore:boolean;
  dirty:boolean;
  restorable:boolean;
  partialLegacy:boolean;
  busy:boolean;
  revisionStamp:string|null;
  restoreMessage:string;
  onRestore:()=>void;
  reviewOnly?:boolean;
};

export default function WorkspaceRevisionHistory({
  versions, title, selected, onSelect, onClose, onOpenSummary, canEdit, canRestore, dirty,
  restorable, partialLegacy, busy, revisionStamp, restoreMessage, onRestore, reviewOnly=false,
}:Props){
  const [confirmation,setConfirmation] = useState<{versionId:string;stamp:string|null}|null>(null);
  const [limit,setLimit] = useState(20);
  const confirm=!!confirmation&&confirmation.versionId===selected?.id&&confirmation.stamp===revisionStamp;
  return <aside className="revision-sidebar" aria-label="페이지 수정 이력">
    <header>
      <h3>수정 이력</h3>
      <button type="button" className="ghost" onClick={onClose} disabled={busy}>현재 편집으로</button>
    </header>
    <p className="revision-note">{title}</p>
    {!versions.length&&<p className="revision-note">{reviewOnly?"기록된 과제정보 변경이 없습니다.":"이 과제에 기록된 저장 버전이 없습니다."}</p>}
    {versions.length>0&&<ol className="revision-versions" aria-label="저장 버전">
      {versions.slice(0,limit).map((version,index)=><li key={version.id}>
        <button type="button" disabled={busy} aria-pressed={selected?.id===version.id} onClick={()=>{setConfirmation(null);onSelect(version.id)}}>
          <strong>{version.actor}</strong>
          {!version.initial&&<time dateTime={version.updatedAt}>{formatTime(version.updatedAt)}</time>}
          {version.legacySummary?<small>이전 방식의 저장 기록 · 칸별 값 없음</small>:version.initial?<small>보관된 첫 변경이 저장되기 전</small>
            :<small>{index===0?"최신 버전":version.restored?"복원으로 저장":"저장"} · {version.items.reduce((count,item)=>count+item.changes.length,0)}개 항목 변경</small>}
        </button>
      </li>)}
    </ol>}
    {versions.length>limit&&<button type="button" className="revision-link" onClick={()=>setLimit(limit+20)}>이전 버전 더 보기</button>}
    {!reviewOnly&&selected&&!restorable&&<p className="revision-note">이 시점의 페이지 값을 복원할 기록이 부족합니다.</p>}
    {selected&&partialLegacy&&<p className="revision-note">이전 방식의 이력은 기록에 남은 입력값만 복원할 수 있습니다.</p>}
    {!reviewOnly&&selected&&restorable&&!canRestore&&<p className="revision-note">현재 저장값과 같습니다.</p>}
    {selected&&dirty&&<p className="revision-note">현재 편집으로 돌아가 작성 중인 변경을 저장하거나 취소한 뒤 복원하세요.</p>}
    {selected&&canEdit&&restorable&&canRestore&&!confirm&&
      <button type="button" className="primary" disabled={dirty||busy} onClick={()=>setConfirmation({versionId:selected.id,stamp:revisionStamp})}>이 버전으로 복원</button>}
    {confirm&&selected&&canEdit&&restorable&&canRestore&&<div className="revision-confirm">
      <p>이 과제의 페이지 입력값을 선택한 시점으로 복원합니다. 복원은 새 저장 이력으로 남습니다.</p>
      <div>
        <button type="button" className="ghost" disabled={busy} onClick={()=>setConfirmation(null)}>취소</button>
        <button type="button" className="primary" disabled={dirty||busy} onClick={onRestore}>{busy?"복원 중…":"복원하고 저장"}</button>
      </div>
    </div>}
    {restoreMessage&&<p role="status" className="revision-note">{restoreMessage}</p>}
    {selected&&<div className="revision-detail">
      <h4>{selected.legacySummary?"보관된 저장 요약":selected.initial?"첫 저장에서 바뀐 항목":"이 저장에서 바뀐 항목"}</h4>
      {selected.legacySummary&&<div className="revision-item"><p>이전 방식으로 저장된 기록입니다. 남아 있는 요약과 수정자·일시를 표시합니다. 칸별 이전·이후 값이 없으면 하이라이트나 복원값을 만들지 않습니다.</p>{selected.legacySummary.title&&<h5>{selected.legacySummary.title}</h5>}{selected.legacySummary.detail&&<p>{selected.legacySummary.detail}</p>}{selected.legacySummary.details?.map((detail,index)=><p key={index}>{detail}</p>)}</div>}
      {selected.items.map(item=><div className="revision-item" key={revisionTargetKey(item)}>
        <h5>{item.label}</h5>
        {item.changes.map(change=><div className="revision-diff" key={JSON.stringify([change.field,change.month])}>
          <strong>{change.month&&`${change.month} · `}{change.label}</strong>
          <div className="revision-values">
            <div className="revision-before"><span>이전</span><del>{formatRevisionValue(change.before,change.unit)}</del></div>
            <span aria-hidden="true">→</span>
            <div className="revision-after"><span>저장값</span><ins>{formatRevisionValue(change.after,change.unit)}</ins></div>
          </div>
        </div>)}
      </div>)}
    </div>}
    <button type="button" className="revision-link" disabled={busy} onClick={onOpenSummary}>전체 저장 요약 보기</button>
  </aside>;
}
