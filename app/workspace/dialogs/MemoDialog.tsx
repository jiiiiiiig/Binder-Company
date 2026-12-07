"use client";
import { useEffect,useRef,useState } from "react";
import { PopupShell } from "../ui/Overlays";

export function MemoPopup({
  title,
  value,
  change,
  close,
}: {
  title: string;
  value: string;
  change: (v: string) => void;
  close: () => void;
}) {
  const input=useRef<HTMLTextAreaElement>(null);
  useEffect(()=>{input.current?.focus();},[]);
  const [draft, setDraft] = useState(value);
  return (
    <PopupShell title={title} close={close}>
      <textarea
        className="memo-area"
        ref={input}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder="담당자, 연락처, 이메일, 참고사항 등을 입력하세요."
      />
      <div className="modal-actions">
        <button className="ghost" onClick={close}>
          취소
        </button>
        <button
          className="primary"
          onClick={() => {
            change(draft);
            close();
          }}
        >
          저장
        </button>
      </div>
    </PopupShell>
  );
}
