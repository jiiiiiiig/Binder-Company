"use client";
import { useState } from "react";
import { sortProjects } from "../../project-order";
import { useScopedState } from '../../ui/useScopedState';
import { ceil2,num,raw10,tk } from "../format";
import type { Project } from "../model";

export function RateInput({
  value,
  readOnly,
  onChange,
}: {
  value: number;
  readOnly?: boolean;
  onChange: (value: number) => void;
}) {
  const [editing, setEditing] = useState(false),
    [draft, setDraft] = useScopedState(`${value}:${editing}`,() => raw10(ceil2(value)),previous=>editing?previous:raw10(ceil2(value)));
  const edit = (text: string) => {
    const next = text.replaceAll(",", "");
    if (!/^\d*(?:\.\d{0,10})?$/.test(next)) return;
    setDraft(next);
    if (next !== "" && next !== ".") onChange(Number(next));
  };
  const finish = () => {
    const value = Number(draft) || 0;
    onChange(value);
    setDraft(raw10(ceil2(value)));
    setEditing(false);
  };
  return (
    <input
      inputMode="decimal"
      value={readOnly ? "100" : draft}
      readOnly={readOnly}
      aria-label="참여율"
      onFocus={() => {
        if (!readOnly) {
          setEditing(true);
          setDraft(raw10(value));
        }
      }}
      onChange={(e) => edit(e.target.value)}
      onBlur={finish}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
    />
  );
}

export function ProjectSelect({
  projects,
  value,
  onChange,
}: {
  projects: Project[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="project-picker">
      <label>
        <select
          aria-label="과제 선택"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        >
          {sortProjects(projects).map((p) => (
            <option key={p.id} value={p.id}>
              ({p.status}) {p.alias}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

export function Budget({
  label,
  budget,
  planned,
  unit,
  onChange,
  highlighted = false,
}: {
  label: string;
  budget: number;
  planned: number;
  unit: string;
  onChange: (v: number) => void;
  highlighted?: boolean;
}) {
  const diff = planned - budget;
  return (
    <article className="budget">
      <b className="budget-title">{label}</b>
      <div className="budget-values">
        <label className={highlighted ? "revision-changed" : undefined}>
          <span>총액</span>
          <div className="budget-value">
            <input
              value={tk(budget)}
              onChange={(e) => onChange(num(e.target.value))}
            />
            <em>{unit}</em>
          </div>
        </label>
        <label>
          <span>현재 계획</span>
          <div className="budget-value">
            <output><strong>{Number.isFinite(planned) ? tk(planned) : "—"}</strong></output>
            <em>{Number.isFinite(planned) ? unit : ""}</em>
          </div>
        </label>
      </div>
      <div className="progress">
        <i
          style={{
            width: `${Number.isFinite(planned) ? Math.min(100, Math.max(0, budget ? (planned / budget) * 100 : 0)) : 0}%`,
          }}
        />
      </div>
      <div className={diff > 0 ? "danger" : ""}>
        {Number.isFinite(diff)
          ? `${diff > 0 ? `초과 +${tk(diff)}` : `부족 ${tk(diff)}`}${unit}`
          : ""}
      </div>
    </article>
  );
}

export function Check({
  label,
  checked,
  onChange,
  disabled = false,
  highlighted = false,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  highlighted?: boolean;
}) {
  return (
    <label className={highlighted ? "check revision-changed" : "check"}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <i>{checked ? "✓" : ""}</i>
      <span>{label}</span>
    </label>
  );
}
