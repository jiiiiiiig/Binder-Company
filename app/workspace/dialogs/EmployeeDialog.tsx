"use client";
import { useState } from "react";
import InsuranceExemptionsEditor from "../../hr/InsuranceExemptionsEditor";
import { calendarMinimumMonth } from "../../runtime-environment";
import type { Employee } from "../model";
import { PopupShell } from "../ui/Overlays";

export function EmployeePopup({
  e,
  existing,
  save,
  close,
  hide,
  remove,
}: {
  e: Employee;
  existing: string[];
  save: (p: Partial<Employee>) => void;
  close: () => void;
  hide: () => void;
  remove: () => void;
}) {
  const [d, setD] = useState({ ...e, memo: e.memo || "" }),
    duplicate = d.id !== e.id && existing.includes(d.id);
  return (
    <PopupShell title="직원 정보" close={close}>
      <div className="form-grid">
        <label>
          사번
          <input
            value={d.id}
            onChange={(x) => setD({ ...d, id: x.target.value })}
          />
          {duplicate && (
            <small className="field-error">이미 사용 중인 사번입니다.</small>
          )}
        </label>
        <label>
          이름
          <input
            value={d.name}
            onChange={(x) => setD({ ...d, name: x.target.value })}
          />
        </label>
        <label>
          입사월
          <input
            type="month"
            min={calendarMinimumMonth}
            value={d.joined}
            onChange={(x) => setD({ ...d, joined: x.target.value })}
          />
        </label>
        <label className="wide">
          급여·인건비 제외 시작 월
          <div className="inline">
            <input
              type="month"
              min={calendarMinimumMonth}
              disabled={!d.left}
              value={d.left || ""}
              onChange={(x) => setD({ ...d, left: x.target.value })}
            />
            <button
              className={!d.left ? "selected" : ""}
              onClick={() => setD({ ...d, left: null })}
            >
              계속 재직
            </button>
            <button
              className={d.left ? "selected" : ""}
              onClick={() => setD({ ...d, left: d.left || d.joined })}
            >
              제외 시작 월 설정
            </button>
          </div>
          <small>
            마지막으로 근무한 달의 다음 달을 입력하세요. 마지막 근무 달의
            급여·인건비·보험료는 반영하고, 입력한 달부터 제외합니다. 기존에
            저장한 월은 그대로 유지됩니다.
          </small>
        </label>
        <InsuranceExemptionsEditor
          values={d.insuranceExemptions || []}
          onChange={(values) => setD({ ...d, insuranceExemptions: values })}
        />
        <label className="wide">
          메모
          <textarea
            className="memo-area compact-memo"
            value={d.memo}
            onChange={(x) => setD({ ...d, memo: x.target.value })}
          />
        </label>
      </div>
      <div className="modal-actions">
        <button className="danger-button" onClick={remove}>
          직원 삭제
        </button>
        <button className="ghost" onClick={hide}>
          직원 숨기기
        </button>
        <button className="ghost" onClick={close}>
          취소
        </button>
        <button
          className="primary"
          disabled={duplicate || !d.id || !d.name}
          onClick={() => save(d)}
        >
          저장
        </button>
      </div>
    </PopupShell>
  );
}
