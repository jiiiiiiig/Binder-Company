"use client";
import { useState } from "react";
import { calendarMinimumMonth } from "../../runtime-environment";
import type { Phase, Project } from "../model";
import { PopupShell } from "../ui/Overlays";

export function PeriodPopup({
  project,
  save,
  close,
}: {
  project: Project;
  save: (p: Phase[]) => void;
  close: () => void;
}) {
  const [rows, setRows] = useState(
    project.phases.map((x) => ({ ...x, stage: x.stage || "" })),
  );
  return (
    <PopupShell title={`${project.alias} 기간·단계·연차 설정`} close={close}>
      <p className="popup-help">
        단계가 없는 과제는 단계 칸을 비워두세요. 연차별 시작·종료월과 예산을
        설정합니다.
      </p>
      <div className="period-editor">
        {rows.map((r, i) => (
          <div key={i}>
            <input
              placeholder="예: 1단계"
              value={r.stage}
              onChange={(e) =>
                setRows(
                  rows.map((x, j) =>
                    j === i ? { ...x, stage: e.target.value } : x,
                  ),
                )
              }
            />
            <input
              placeholder="예: 1차년도"
              value={r.label}
              onChange={(e) =>
                setRows(
                  rows.map((x, j) =>
                    j === i ? { ...x, label: e.target.value } : x,
                  ),
                )
              }
            />
            <input
              type="month"
              min={calendarMinimumMonth}
              value={r.start}
              onChange={(e) =>
                setRows(
                  rows.map((x, j) =>
                    j === i ? { ...x, start: e.target.value } : x,
                  ),
                )
              }
            />
            <input
              type="month"
              min={calendarMinimumMonth}
              value={r.end}
              onChange={(e) =>
                setRows(
                  rows.map((x, j) =>
                    j === i ? { ...x, end: e.target.value } : x,
                  ),
                )
              }
            />
            <button onClick={() => setRows(rows.filter((_, j) => j !== i))}>
              ×
            </button>
          </div>
        ))}
      </div>
      <button
        className="ghost add-period"
        onClick={() =>
          setRows([
            ...rows,
            {
              stage: "",
              label: `${rows.length + 1}차년도`,
              start: rows.at(-1)?.end || project.start,
              end: rows.at(-1)?.end || project.end,
              cashBudget: 0,
              inkindBudget: 0,
              laborChecks: {},
            },
          ])
        }
      >
        + 연차 추가
      </button>
      <div className="modal-actions">
        <button className="ghost" onClick={close}>
          취소
        </button>
        <button className="primary" onClick={() => save(rows)}>
          저장
        </button>
      </div>
    </PopupShell>
  );
}
