"use client";
import { useEffect,useLayoutEffect,useMemo,useRef,useState } from "react";
import { replaceControlCharacters } from '../text-safety.ts';
import { useScopedState } from '../ui/useScopedState';
import { DOCUMENTS } from "./FinanceForms";
import { evidenceChecklist,type FinanceAttachment,type FinanceData,type FinanceEntityType } from "./model";
import {
downloadFinanceAttachment,FINANCE_FILE_LIMIT,loadFinance,restoreFinanceAttachment,
trashFinanceAttachment,uploadFinanceAttachment,
} from "./store";

export interface FinanceEvidencePanelProps {
  data: FinanceData;
  entityType: FinanceEntityType;
  entityId: string;
  onRefresh: () => Promise<void> | void;
  onClose: () => void;
  readOnly: boolean;
  local: boolean;
  dirty: boolean;
}
const label = (documentType: string) => Object.hasOwn(DOCUMENTS, documentType) ? DOCUMENTS[documentType] : documentType;
const reason = (error: unknown) => error instanceof Error ? error.message : "요청을 완료하지 못했습니다. 다시 확인해주세요.";
const sizeText = (size: number) => size < 1024 ? `${size} B` : size < 1024 * 1024 ? `${(size / 1024).toFixed(1)} KB` : `${(size / (1024 * 1024)).toFixed(1)} MB`;
function entityExists(data: FinanceData, type: FinanceEntityType, id: string): boolean {
  const collection = type === "contract" ? data.contracts : type === "invoice" ? data.invoices : type === "bankTransaction" ? data.bankTransactions : data.bankAccounts;
  return collection.some(item => item.id === id);
}
function fileDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = replaceControlCharacters(fileName.replace(/[\\/]/g, "_"), "_", true) || "증빙";
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Keep the Blob alive long enough for the browser download, then release memory.
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** The parent supplies the only dialog/portal; this component never opens a nested overlay. */
export default function FinanceEvidencePanel({ data, entityType, entityId, onRefresh, onClose, readOnly, local, dirty }: FinanceEvidencePanelProps) {
  const scope = `${entityType}:${entityId}`;
  const [documentType, setDocumentType] = useState("other");
  const [previousId, setPreviousId] = useScopedState(scope,()=>"");
  const [files, setFiles] = useScopedState<File[]>(scope,()=>[]);
  const [busy, setBusy] = useScopedState(scope,()=>false);
  const [progress, setProgress] = useScopedState(scope,()=>"");
  const [message, setMessage] = useScopedState(scope,()=>"");
  const [error, setError] = useScopedState(scope,()=>"");
  const [showTrash, setShowTrash] = useScopedState(scope,()=>false);
  const liveRef = useRef(true);
  const operationRef = useRef(0);
  const scopeRef = useRef(scope);
  const flagsRef = useRef({ readOnly, local, dirty });
  const fileInputRef = useRef<HTMLInputElement>(null);
  useLayoutEffect(()=>{scopeRef.current = scope;
  flagsRef.current = { readOnly, local, dirty };},[scope,readOnly,local,dirty]);
  useEffect(() => {
    liveRef.current = true;
    return () => { liveRef.current = false; operationRef.current += 1; };
  }, []);
  useEffect(() => {
    operationRef.current += 1;
    if (fileInputRef.current) fileInputRef.current.value = "";
  }, [scope]);

  const attachments = useMemo(() => data.attachments.filter(item => item.entityType === entityType && item.entityId === entityId), [data.attachments, entityType, entityId]);
  const checklist = useMemo(() => evidenceChecklist(data, entityType, entityId), [data, entityType, entityId]);
  const documentTypes = [...new Set([...Object.keys(DOCUMENTS), ...checklist.map(item => item.documentType), ...attachments.map(item => item.documentType)])];
  const previous = attachments.find(item => item.id === previousId);
  const active = attachments.filter(item => item.status === "active" && !item.deletedAt).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.version - a.version);
  const trashed = attachments.filter(item => item.status === "trashed");
  const displayed = attachments.filter(item => readOnly ? item.status === "active" && !item.deletedAt : item.status !== "trashed" || showTrash).sort((a, b) => {
    const priority = { active: 0, pending: 1, trashed: 2 };
    return priority[a.status] - priority[b.status] || b.createdAt.localeCompare(a.createdAt) || b.version - a.version;
  });
  const canWrite = !readOnly && !local && !dirty;
  const stillHere = (operation: number, capturedScope: string) => liveRef.current && operationRef.current === operation && scopeRef.current === capturedScope;
  const begin = () => { const operation = ++operationRef.current; setBusy(true); setError(""); setMessage(""); return operation; };
  const writable = () => {
    if (flagsRef.current.local) throw new Error("로컬 미리보기에서는 증빙을 서버에 업로드할 수 없습니다.");
    if (flagsRef.current.readOnly) throw new Error("조회 전용 권한에서는 증빙을 변경할 수 없습니다.");
    if (flagsRef.current.dirty) throw new Error("상단에서 작성 내용을 먼저 저장한 뒤 증빙을 등록·변경해주세요.");
  };
  const refresh = async (operation: number, capturedScope: string) => {
    if (!stillHere(operation, capturedScope)) return "";
    try { await onRefresh(); return ""; }
    catch (cause) { return ` 처리 결과 목록을 새로 불러오지 못했습니다: ${reason(cause)}`; }
  };
  /** Server preflight, not the possibly stale dialog metadata. Mutation RPC checks again atomically. */
  const latest = async (attachment?: FinanceAttachment) => {
    writable();
    const snapshot = await loadFinance();
    writable();
    if (snapshot.role !== "owner" && snapshot.role !== "editor") throw new Error("증빙 수정 권한이 없습니다.");
    if (!entityExists(snapshot.data, entityType, entityId)) throw new Error("연결할 자료가 서버에 없습니다. 상단에서 자료를 먼저 저장해주세요.");
    if (!attachment) return undefined;
    const current = snapshot.data.attachments.find(item => item.id === attachment.id);
    if (!current || current.entityType !== entityType || current.entityId !== entityId || current.revision !== attachment.revision || current.status !== attachment.status || current.path !== attachment.path || current.checksum !== attachment.checksum) throw new Error("증빙이 다른 곳에서 변경되었습니다. 목록을 새로 불러온 뒤 다시 선택해주세요.");
    return current;
  };

  const upload = async () => {
    if (busy) return;
    try {
      writable();
      if (!files.length) throw new Error("등록할 파일을 선택해주세요.");
      if (previousId && (!previous || previous.status !== "active" || previous.deletedAt)) throw new Error("새 버전으로 등록할 기존 원본을 다시 선택해주세요.");
      if (previousId && files.length !== 1) throw new Error("기존 원본의 새 버전은 파일 한 개만 선택해주세요.");
      if (files.some(file => file.size < 1 || file.size > FINANCE_FILE_LIMIT)) throw new Error("파일은 각각 0바이트보다 크고 20MiB 이하여야 합니다.");
    } catch (cause) { setError(reason(cause)); return; }
    const operation = begin(), capturedScope = scope;
    const selected = [...files];
    let completed = 0, attempted = false;
    const succeeded = new Set<File>();
    const failures: { file: File; message: string }[] = [];
    try {
      const serverPrevious = await latest(previous);
      if (!stillHere(operation, capturedScope)) return;
      for (const [index, file] of selected.entries()) {
        if (!stillHere(operation, capturedScope)) break;
        writable();
        setProgress(`증빙 등록 중 ${index + 1}/${selected.length} · ${file.name}`);
        attempted = true;
        try {
          await uploadFinanceAttachment(file, { entityType, entityId, documentType: serverPrevious?.documentType ?? documentType, ...(serverPrevious ? { previousAttachmentId: serverPrevious.id } : {}) });
          completed += 1;
          succeeded.add(file);
        } catch (cause) { failures.push({ file, message: reason(cause) }); }
      }
      if (!stillHere(operation, capturedScope)) return;
      const warning = attempted ? await refresh(operation, capturedScope) : "";
      if (!stillHere(operation, capturedScope)) return;
      setFiles(failures.map(item => item.file));
      if (fileInputRef.current) fileInputRef.current.value = "";
      if (completed && !failures.length) setPreviousId("");
      if (completed) setMessage(`${completed}개 증빙을 등록했습니다.${warning}`);
      else if (warning) setMessage(warning.trim());
      if (failures.length) setError(`${completed ? `${completed}개 등록 완료 · ` : ""}${failures.length}개 등록 실패. ${failures.map(item => `${item.file.name}: ${item.message}`).join(" / ")}`);
    } catch (cause) {
      const warning = await refresh(operation, capturedScope);
      if (stillHere(operation, capturedScope)) {
        setFiles(selected.filter(file => !succeeded.has(file)));
        if (fileInputRef.current) fileInputRef.current.value = "";
        setError(`${completed ? `${completed}개 등록 완료 · 나머지 등록이 중단되었습니다. ` : ""}${reason(cause)}${warning}`);
      }
    } finally {
      if (stillHere(operation, capturedScope)) { setBusy(false); setProgress(""); }
    }
  };

  const changeStatus = async (attachment: FinanceAttachment, target: "active" | "trashed") => {
    if (busy || !canWrite) return;
    if (target === "trashed" && !window.confirm(`‘${attachment.fileName}’을 휴지통으로 이동할까요? 원본은 영구 삭제되지 않으며 복원할 수 있습니다.`)) return;
    const operation = begin(), capturedScope = scope;
    let succeeded = false;
    try {
      const current = await latest(attachment);
      if (!stillHere(operation, capturedScope) || !current) return;
      if (target === "active") await restoreFinanceAttachment(current);
      else await trashFinanceAttachment(current);
      succeeded = true;
      const warning = await refresh(operation, capturedScope);
      if (stillHere(operation, capturedScope)) {
        if (previousId === attachment.id) setPreviousId("");
        setMessage(`${target === "active" ? "증빙을 복원했습니다." : "증빙을 휴지통으로 이동했습니다."}${warning}`);
      }
    } catch (cause) {
      const warning = await refresh(operation, capturedScope);
      if (stillHere(operation, capturedScope)) setError(`${succeeded ? "서버 변경은 완료되었습니다. " : ""}${reason(cause)}${warning}`);
    } finally {
      if (stillHere(operation, capturedScope)) setBusy(false);
    }
  };

  const download = async (attachment: FinanceAttachment) => {
    if (busy) return;
    if (local) { setError("로컬 미리보기에서는 비공개 원본을 다운로드할 수 없습니다."); return; }
    const operation = begin(), capturedScope = scope;
    setProgress("접근 권한과 원본 파일을 확인하는 중…");
    try {
      const blob = await downloadFinanceAttachment(attachment);
      if (!stillHere(operation, capturedScope)) return;
      fileDownload(blob, attachment.fileName);
      setMessage("증빙 다운로드를 시작했습니다.");
    } catch (cause) { if (stillHere(operation, capturedScope)) setError(reason(cause)); }
    finally { if (stillHere(operation, capturedScope)) { setBusy(false); setProgress(""); } }
  };

  return <section className="finance-evidence" aria-busy={busy}>
    {local && <p className="finance-hint">로컬 미리보기입니다. 증빙 업로드·다운로드는 운영 연결 후 사용할 수 있습니다.</p>}
    {!local && dirty && <p className="finance-hint">작성 내용을 상단에서 먼저 저장하면 증빙을 등록·변경할 수 있습니다.</p>}
    {checklist.length > 0 && <div className="finance-evidence-checklist" aria-label="필수 증빙 현황">
      {checklist.map(item => <span key={item.documentType} className={item.present ? "is-complete" : "is-missing"}>{item.present ? "✓" : "○"} {label(item.documentType)} · {item.present ? "등록" : "미등록"}</span>)}
    </div>}

    {!readOnly && <fieldset className="finance-evidence-upload" disabled={!canWrite || busy}>
      <legend>증빙 등록</legend>
      <div className="finance-form-grid">
        <label>문서 종류<select value={previous?.documentType ?? documentType} disabled={!!previousId || !canWrite || busy} onChange={event => setDocumentType(event.target.value)}>{documentTypes.map(type => <option key={type} value={type}>{label(type)}</option>)}</select></label>
        <label>등록 방식<select value={previousId} onChange={event => { setPreviousId(event.target.value); setFiles([]); setError(""); if (fileInputRef.current) fileInputRef.current.value = ""; }}>
          <option value="">새 증빙 추가</option>
          {active.map(item => <option key={item.id} value={item.id}>{label(item.documentType)} · {item.fileName} · v{item.version}의 새 버전</option>)}
        </select></label>
        <label className="finance-wide">파일 선택<input ref={fileInputRef} type="file" multiple={!previousId} accept=".pdf,.xlsx,.xls,.docx,.png,.jpg,.jpeg" onChange={event => { setFiles(Array.from(event.target.files ?? [])); setError(""); setMessage(""); }} /></label>
      </div>
      {files.length > 0 && <ul className="finance-evidence-selection">{files.map((file, index) => <li key={`${file.name}:${file.size}:${index}`}>{file.name} <small>{sizeText(file.size)}</small></li>)}</ul>}
      <div className="finance-evidence-upload-actions"><small>PDF·Excel·Word·PNG·JPG, 파일당 20MiB 이하. 새 버전 등록 시 기존 원본은 보존됩니다.</small><button type="button" className="primary" disabled={!canWrite || busy || !files.length} onClick={() => void upload()}>{previousId ? "새 버전 등록" : "증빙 등록"}</button></div>
    </fieldset>}

    <div className="finance-evidence-list-head"><h3>등록 증빙 <small>{active.length}개</small></h3>{trashed.length > 0 && !readOnly && <label><input type="checkbox" checked={showTrash} disabled={busy} onChange={event => setShowTrash(event.target.checked)} />휴지통 {trashed.length}개 보기</label>}</div>
    {displayed.length === 0 ? <p className="finance-evidence-empty">등록된 증빙이 없습니다.</p> : <ul className="finance-doclist">{displayed.map(item => <li key={item.id} className={`finance-evidence-file is-${item.status}`}>
      <div className="finance-evidence-file-name"><span>{label(item.documentType)}</span><strong>{item.fileName}</strong><small>v{item.version} · {sizeText(item.size)} · {new Date(item.createdAt).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul" })}{item.status === "pending" ? " · 등록 대기" : item.status === "trashed" ? " · 휴지통" : ""}</small></div>
      <div className="finance-evidence-file-actions">
        <button type="button" className="ghost" disabled={busy || local || item.status === "pending" || (readOnly && item.status !== "active")} onClick={() => void download(item)}>다운로드</button>
        {!readOnly && item.status !== "pending" && <button type="button" className="ghost" disabled={busy || !canWrite} onClick={() => void changeStatus(item, item.status === "trashed" ? "active" : "trashed")}>{item.status === "trashed" ? "복원" : "휴지통"}</button>}
      </div>
    </li>)}</ul>}

    {progress && <p role="status" className="finance-evidence-progress">{progress}</p>}
    {message && <p role="status" className="finance-message">{message}</p>}
    {error && <p role="alert" className="finance-error">{error}</p>}
    <div className="finance-dialog-actions"><button type="button" className="ghost" onClick={onClose}>닫기</button></div>
  </section>;
}
