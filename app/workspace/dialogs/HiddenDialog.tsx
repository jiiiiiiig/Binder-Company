"use client";
import { useState } from "react";
import type { Employee } from "../model";
import { PopupShell } from "../ui/Overlays";

export function HiddenPopup({
  employees,
  restore,
  close,
}: {
  employees: Employee[];
  restore: (ids: string[]) => void;
  close: () => void;
}) {
  const [ids, setIds] = useState<string[]>([]);
  return (
    <PopupShell title="숨긴 직원 관리" close={close}>
      {employees.length === 0 ? (
        <p>숨긴 직원이 없습니다.</p>
      ) : (
        <div className="hidden-list">
          {employees.map((e) => (
            <label key={e.id}>
              <input
                type="checkbox"
                checked={ids.includes(e.id)}
                onChange={(x) =>
                  setIds(
                    x.target.checked
                      ? [...ids, e.id]
                      : ids.filter((id) => id !== e.id),
                  )
                }
              />
              <b>{e.name}</b>
              <span>
                {e.joined} 입사 · {e.left ? `${e.left} 퇴사` : "재직중"}
              </span>
            </label>
          ))}
        </div>
      )}
      <div className="modal-actions">
        <button className="ghost" onClick={close}>
          취소
        </button>
        <button
          className="primary"
          disabled={!ids.length}
          onClick={() => restore(ids)}
        >
          선택 직원 숨김 해제
        </button>
      </div>
    </PopupShell>
  );
}
