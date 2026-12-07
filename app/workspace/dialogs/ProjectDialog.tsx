"use client";
import { useEffect, useState } from "react";
import type { FundingStandard } from "../../expense-model";
import {
  categoryForStandard,
  fundingStandardLabels,
} from "../../expense-model";
import { calendarMinimumMonth } from "../../runtime-environment";
import { phase } from "../demo-data";
import type { Phase, Project, Status } from "../model";
import { PopupShell } from "../ui/Overlays";

export function ProjectPopup({
  project,
  baseProject,
  save,
  remove,
  close,
}: {
  project: Project;
  baseProject?: Project;
  save: (p: Project, opened: Project, openedBase?: Project) => Promise<boolean>;
  remove: () => void;
  close: () => void;
}) {
  const [opened] = useState(() => structuredClone(project));
  const [openedBase] = useState(() =>
    baseProject ? structuredClone(baseProject) : undefined,
  );
  const [d, setD] = useState(structuredClone(project));
  const [saving, setSaving] = useState(false),
    [saveError, setSaveError] = useState("");
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (JSON.stringify(d) !== JSON.stringify(opened)) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [d, opened]);
  const leadSingle = d.role === "주관" || d.role === "주관(단독)";
  const editPhase = (index: number, patch: Partial<Phase>) =>
    setD((current) => ({
      ...current,
      phases: current.phases.map((item, i) =>
        i === index ? { ...item, ...patch } : item,
      ),
    }));
  const addPhase = () =>
    setD((current) => {
      const previous = current.phases.at(-1);
      return {
        ...current,
        phases: [
          ...current.phases,
          {
            ...phase(
              `${current.phases.length + 1}차년도`,
              previous?.end || current.start,
              previous?.end || current.end,
              0,
              0,
            ),
            id: `${current.id}-phase-${Date.now()}`,
            stage: "",
          },
        ],
      };
    });
  const saveProject = async () => {
    if (saving) return;
    setSaving(true);
    setSaveError("");
    try {
      const phases = d.phases.filter((item) => item.start && item.end),
        fundingStandard = d.fundingStandard || "innovation";
      const ok = await save(
        {
          ...d,
          fundingStandard,
          phases,
          start: phases[0]?.start || d.start,
          end: phases.at(-1)?.end || d.end,
          lines: d.lines.map((line) => ({
            ...line,
            category: categoryForStandard(line.category, fundingStandard),
          })),
        },
        opened,
        openedBase,
      );
      if (!ok)
        setSaveError(
          "서버에 저장되지 않았습니다. 작성 내용은 이 창에 남아 있습니다. 상단 상태를 확인해주세요.",
        );
    } catch {
      setSaveError("저장하지 못했습니다. 작성 내용은 유지됩니다.");
    } finally {
      setSaving(false);
    }
  };
  return (
    <PopupShell
      title={`${project.alias} 과제정보`}
      close={saving ? () => {} : close}
    >
      <fieldset
        disabled={saving}
        className="project-form"
        style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}
      >
        <label>
          상태
          <select
            value={d.status}
            onChange={(e) => setD({ ...d, status: e.target.value as Status })}
          >
            <option>수행완료</option>
            <option>참여중</option>
            <option>지원중</option>
            <option>탈락</option>
          </select>
        </label>
        <label>
          별명
          <input
            value={d.alias}
            onChange={(e) => setD({ ...d, alias: e.target.value })}
          />
        </label>
        <label>
          과제관리번호
          <input
            value={d.managementNo || ""}
            onChange={(e) => setD({ ...d, managementNo: e.target.value })}
          />
        </label>
        <label>
          참여형태
          <select
            className="kind"
            value={d.role}
            onChange={(e) =>
              setD({ ...d, role: e.target.value as Project["role"] })
            }
          >
            <option>주관</option>
            <option>공동</option>
            <option>위탁</option>
            <option>주관(단독)</option>
          </select>
        </label>
        <label className="single-check">
          3책5공{" "}
          <input
            type="checkbox"
            checked={d.threeFive}
            onChange={(e) => setD({ ...d, threeFive: e.target.checked })}
          />
        </label>
        <label>
          인건비 계산 방식
          <select
            value={
              d.laborMethod === "actual-insurance"
                ? "actual-insurance"
                : d.multiplier
                  ? "1.1"
                  : "1"
            }
            onChange={(e) =>
              setD({
                ...d,
                laborMethod:
                  e.target.value === "actual-insurance"
                    ? "actual-insurance"
                    : "legacy",
                multiplier: e.target.value === "1.1",
              })
            }
          >
            <option value="1">1배 · 급여만</option>
            <option value="1.1">1.1배 · 기존 지급액 유지</option>
            <option value="actual-insurance">
              실제 4대보험 · 회사 부담금 합산
            </option>
          </select>
        </label>
        {(d.laborMethod === "actual-insurance" || d.multiplier) && (
          <p className="hr-notice">
            퇴직급여는 직원별 실제 입사일과 월에 따라 자동 판단합니다. 실제
            1주년부터 해당 연차 내 소급하며, 1.1배 지급액에 별도로 더하지
            않습니다.
          </p>
        )}
        <label>
          청년의무 필요 인원
          <input
            type="number"
            min="0"
            max="100"
            step="1"
            value={d.youthRequired || 0}
            onChange={(e) =>
              setD({
                ...d,
                youthRequired: Math.max(
                  0,
                  Math.min(100, Math.floor(Number(e.target.value))),
                ),
              })
            }
          />
        </label>
        {!leadSingle && (
          <label>
            주관 연구책임자
            <textarea
              value={d.lead}
              onChange={(e) => setD({ ...d, lead: e.target.value })}
            />
          </label>
        )}
        <label>
          {leadSingle ? "연구책임자" : `${d.role} 연구책임자`}
          <textarea
            value={d.ourLead}
            onChange={(e) => setD({ ...d, ourLead: e.target.value })}
          />
        </label>
        {[
          ["과제명", "name"],
          ["과제번호", "number"],
          ["사업명", "program"],
          ["소관부처", "ministry"],
          ["접수처", "submission"],
          ["집행처", "payment"],
        ].map(([n, k]) => (
          <label
            key={k}
            className={k === "name" || k === "program" ? "wide" : ""}
          >
            {n}
            <textarea
              value={String(d[k as keyof Project] || "")}
              onChange={(e) => setD({ ...d, [k]: e.target.value })}
            />
          </label>
        ))}
        <fieldset className="funding-standard wide">
          <legend>연구비 기준</legend>
          <div>
            {(Object.keys(fundingStandardLabels) as FundingStandard[]).map(
              (value) => (
                <label key={value}>
                  <input
                    type="radio"
                    name="funding-standard"
                    value={value}
                    checked={(d.fundingStandard || "innovation") === value}
                    onChange={() => setD({ ...d, fundingStandard: value })}
                  />
                  <span>{fundingStandardLabels[value]}</span>
                </label>
              ),
            )}
          </div>
          <small>
            기준을 변경해 저장하면 기존 내역의 금액·메모·집행·증빙 상태를 유지한
            채 새 기준의 가장 가까운 비목으로 옮깁니다.
          </small>
        </fieldset>
        <section className="project-period-section wide">
          <div className="project-period-heading">
            <div>
              <h3>과제 참여기간 · 연차 설정</h3>
              <p>
                연차별 시작월과 종료월을 선택하면 전체 참여기간이 자동
                반영됩니다.
              </p>
            </div>
            <button type="button" className="ghost" onClick={addPhase}>
              + 연차 추가
            </button>
          </div>
          <div className="project-period-labels" aria-hidden="true">
            <span>단계</span>
            <span>연차</span>
            <span>시작월</span>
            <span>종료월</span>
            <span />
          </div>
          <div className="project-period-rows">
            {d.phases.map((item, index) => (
              <div className="project-period-row" key={index}>
                <input
                  aria-label={`${index + 1}번째 단계`}
                  placeholder="단계 없음"
                  value={item.stage || ""}
                  onChange={(e) => editPhase(index, { stage: e.target.value })}
                />
                <input
                  aria-label={`${index + 1}번째 연차`}
                  placeholder={`${index + 1}차년도`}
                  value={item.label}
                  onChange={(e) => editPhase(index, { label: e.target.value })}
                />
                <input
                  aria-label={`${item.label} 시작월`}
                  type="month"
                  min={calendarMinimumMonth}
                  value={item.start}
                  onChange={(e) => editPhase(index, { start: e.target.value })}
                />
                <input
                  aria-label={`${item.label} 종료월`}
                  type="month"
                  min={calendarMinimumMonth}
                  value={item.end}
                  onChange={(e) => editPhase(index, { end: e.target.value })}
                />
                <button
                  type="button"
                  className="period-remove"
                  aria-label={`${item.label} 삭제`}
                  disabled={d.phases.length === 1}
                  onClick={() =>
                    setD({
                      ...d,
                      phases: d.phases.filter((_, i) => i !== index),
                    })
                  }
                >
                  ×
                </button>
              </div>
            ))}
          </div>
          <strong className="project-period-result">
            전체 참여기간 {d.phases[0]?.start || d.start} ~{" "}
            {d.phases.at(-1)?.end || d.end}
          </strong>
        </section>
        <label className="wide">
          전문기관
          <input
            placeholder="전문기관명"
            value={d.agency}
            onChange={(e) => setD({ ...d, agency: e.target.value })}
          />
          <textarea
            placeholder="연락처·메모"
            value={d.agencyMemo}
            onChange={(e) => setD({ ...d, agencyMemo: e.target.value })}
          />
        </label>
        <label className="wide">
          회계법인
          <input
            placeholder="회계법인명"
            value={d.accounting}
            onChange={(e) => setD({ ...d, accounting: e.target.value })}
          />
          <textarea
            placeholder="연락처·메모"
            value={d.accountingMemo}
            onChange={(e) => setD({ ...d, accountingMemo: e.target.value })}
          />
        </label>
        <label className="wide">
          참여기관
          <textarea
            value={d.participants}
            onChange={(e) => setD({ ...d, participants: e.target.value })}
          />
        </label>
      </fieldset>
      {saveError && <p role="alert">{saveError}</p>}
      <div className="modal-actions">
        <button disabled={saving} className="danger-button" onClick={remove}>
          과제 삭제
        </button>
        <button disabled={saving} className="ghost" onClick={close}>
          취소
        </button>
        <button disabled={saving} className="primary" onClick={saveProject}>
          {saving ? "서버 저장 중…" : "서버에 저장"}
        </button>
      </div>
    </PopupShell>
  );
}
