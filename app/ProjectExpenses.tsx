"use client";
import {
  useEffect,
  useMemo,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import {
  categoriesFor,
  combinedExecution,
  hasDirectIndirectSplit,
  lineBelongsToPhase,
  type FundingStandard,
} from "./expense-model";
import type { RevisionHighlight } from "./workspace-restore";

type Line = {
  id: string;
  phaseId?: string;
  category: string;
  title: string;
  cash: number;
  inkind: number;
  carryoverCash?: number;
  executed: boolean;
  evidence: boolean;
  memo: string;
};
type Phase = {
  id?: string;
  stage?: string;
  label: string;
  start: string;
  end: string;
  cashBudget: number;
  inkindBudget: number;
  laborCashBudget?: number;
  laborInkindBudget?: number;
  laborCarryoverCashBudget?: number;
  laborChecks: Record<string, { cash: boolean; inkind: boolean }>;
};
type Project = {
  id: string;
  fundingStandard?: FundingStandard;
  phases?: Phase[];
  lines: Line[];
};
type Popup = { type: "line"; projectId?: string; id: string } | null;
const defaultWidths = [11, 24, 12, 12, 14, 13, 9, 5];
const money = (n: number) =>
  Number.isFinite(n)
    ? Math.round(n).toLocaleString("ko-KR") + "원"
    : "확인 필요";
const pct = (n: number) =>
  Number.isFinite(n) ? `${n.toFixed(2)}%` : "확인 필요";
const numberOf = (s: string) =>
  Number(s.replaceAll(",", "").replace("원", "")) || 0;

function Box({
  checked,
  onChange,
  label,
  className = "",
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  className?: string;
}) {
  return (
    <label className={`expense-check ${className}`}>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}

function MoneyEditor({
  value,
  onChange,
  disabled = false,
}: {
  value: number;
  onChange: (value: number) => void;
  disabled?: boolean;
}) {
  if (disabled) return <span className="money-editor-disabled">—</span>;
  return (
    <label className="money-editor">
      <input
        inputMode="numeric"
        value={value ? value.toLocaleString("ko-KR") : ""}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => onChange(numberOf(event.target.value))}
      />
      <span>원</span>
    </label>
  );
}

export default function ProjectExpenses({
  header,
  project,
  phase,
  labor,
  patchProject,
  patchPhase,
  setPopup,
  historyButton,
  highlight,
  readOnly,
}: {
  header: ReactNode;
  project: Project;
  phase: Phase;
  labor: {
    k: string;
    cash: number;
    inkind: number;
    executedCash?: number;
    executedInkind?: number;
  }[];
  patchProject: (p: Partial<Project>) => void;
  patchPhase: (p: Partial<Phase>) => void;
  setPopup: (p: Popup) => void;
  historyButton?: ReactNode;
  highlight: RevisionHighlight;
  readOnly: boolean;
}) {
  const [widths, setWidths] = useState<number[]>(() => {
    if (typeof window === "undefined") return defaultWidths;
    try {
      const stored = JSON.parse(
        localStorage.getItem("binder-table-widths:expenses") || "null",
      );
      return Array.isArray(stored) && stored.length === defaultWidths.length
        ? stored
        : defaultWidths;
    } catch {
      return defaultWidths;
    }
  });
  useEffect(() => {
    localStorage.setItem(
      "binder-table-widths:expenses",
      JSON.stringify(widths),
    );
  }, [widths]);
  const resize = (
    index: number,
    event: ReactPointerEvent<HTMLButtonElement>,
  ) => {
    if (index >= widths.length - 1) return;
    event.preventDefault();
    event.stopPropagation();
    const start = event.clientX,
      current = widths[index],
      next = widths[index + 1],
      table = event.currentTarget.closest("table");
    const move = (pointer: PointerEvent) => {
      const delta =
        ((pointer.clientX - start) / (table?.clientWidth || 1000)) * 100;
      const minCurrent = index === 1 ? 12 : 5,
        minNext = index + 1 === 1 ? 12 : 5;
      if (current + delta < minCurrent || next - delta < minNext) return;
      setWidths((values) =>
        values.map((value, i) =>
          i === index
            ? current + delta
            : i === index + 1
              ? next - delta
              : value,
        ),
      );
    };
    const up = () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
  };
  const categories = useMemo(
    () => categoriesFor(project.fundingStandard),
    [project.fundingStandard],
  );
  const categoryKeys = useMemo(
    () => new Set(categories.map((category) => category.key)),
    [categories],
  );
  const activePhaseId = phase.id || project.phases?.[0]?.id || "phase-1";
  const firstPhaseId = project.phases?.[0]?.id || activePhaseId;
  const changed = (
    group: Parameters<RevisionHighlight>[0],
    itemId: string,
    field: string,
  ) => (highlight(group, itemId, field) ? "revision-changed" : "");
  const belongsToPhase = (line: Line) =>
    lineBelongsToPhase(line.phaseId, activePhaseId, firstPhaseId);
  const phaseLines = project.lines
    .filter(belongsToPhase)
    .filter((line) => categoryKeys.has(line.category));
  const edit = (id: string, p: Partial<Line>) =>
    patchProject({
      lines: project.lines.map((l) => (l.id === id ? { ...l, ...p } : l)),
    });
  const remove = (id: string) =>
    patchProject({ lines: project.lines.filter((l) => l.id !== id) });
  const add = (category: string) =>
    patchProject({
      lines: [
        ...project.lines,
        {
          id: crypto.randomUUID(),
          phaseId: activePhaseId,
          category,
          title: "새 내역",
          cash: 0,
          inkind: 0,
          carryoverCash: 0,
          executed: false,
          evidence: false,
          memo: "",
        },
      ],
    });
  const laborBudgetCash = phase.laborCashBudget ?? phase.cashBudget,
    laborBudgetInkind = phase.laborInkindBudget ?? phase.inkindBudget,
    laborCarryover = phase.laborCarryoverCashBudget ?? 0;
  const sum = (category: string, key: "cash" | "inkind" | "carryoverCash") =>
    category === "labor"
      ? key === "cash"
        ? laborBudgetCash
        : key === "inkind"
          ? laborBudgetInkind
          : laborCarryover
      : phaseLines
          .filter((l) => l.category === category)
          .reduce((total, line) => total + (line[key] || 0), 0);
  const directCash = categories
      .filter((c) => c.direct)
      .reduce((total, c) => total + sum(c.key, "cash"), 0),
    directInkind = categories
      .filter((c) => c.direct)
      .reduce((total, c) => total + sum(c.key, "inkind"), 0),
    directCarryover = categories
      .filter((c) => c.direct)
      .reduce((total, c) => total + sum(c.key, "carryoverCash"), 0);
  const allCash = categories.reduce(
      (total, c) => total + sum(c.key, "cash"),
      0,
    ),
    allInkind = categories.reduce(
      (total, c) => total + sum(c.key, "inkind"),
      0,
    ),
    allCarryover = categories.reduce(
      (total, c) => total + sum(c.key, "carryoverCash"),
      0,
    );
  const executedLabor = labor.reduce(
    (total, item) =>
      total +
      (phase.laborChecks[item.k]?.cash ? (item.executedCash ?? item.cash) : 0) +
      (phase.laborChecks[item.k]?.inkind
        ? (item.executedInkind ?? item.inkind)
        : 0),
    0,
  );
  const executedLines = phaseLines
    .filter((l) => l.executed)
    .reduce(
      (total, line) =>
        total + line.cash + line.inkind + (line.carryoverCash || 0),
      0,
    );
  const budget = phase.cashBudget + phase.inkindBudget + allCarryover,
    { executed, rate } = combinedExecution(
      executedLabor,
      executedLines,
      budget,
    );
  const laborBudget = laborBudgetCash + laborBudgetInkind + laborCarryover,
    laborRate = Number.isFinite(executedLabor)
      ? laborBudget
        ? (executedLabor / laborBudget) * 100
        : 0
      : NaN;
  const summaryRow = (
    name: string,
    klass: string,
    cash: number,
    inkind: number,
    carryover: number,
  ) => (
    <tr className={klass}>
      <td className="summary-name">{name}</td>
      <td className="summary-label">합계</td>
      <td className="money-cell">{money(cash)}</td>
      <td className="money-cell">{money(inkind)}</td>
      <td className="money-cell">{money(carryover)}</td>
      <td></td>
      <td></td>
      <td></td>
    </tr>
  );
  const split = hasDirectIndirectSplit(project.fundingStandard);
  return (
    <>
      <div className="project-workspace-sticky">
        {header}
        {historyButton && (
          <div className="revision-workspace-toolbar">{historyButton}</div>
        )}
        <fieldset className="revision-editable" disabled={readOnly}>
          <div className="expense-kpis expense-kpis-v10">
            <article
              className={changed("expense-budget", activePhaseId, "cashBudget")}
            >
              <span>연차 현금 총액</span>
              <MoneyEditor
                value={phase.cashBudget}
                onChange={(value) => patchPhase({ cashBudget: value })}
              />
              <small>남은금액 {money(phase.cashBudget - allCash)}</small>
            </article>
            <article
              className={changed(
                "expense-budget",
                activePhaseId,
                "inkindBudget",
              )}
            >
              <span>연차 현물 총액</span>
              <MoneyEditor
                value={phase.inkindBudget}
                onChange={(value) => patchPhase({ inkindBudget: value })}
              />
              <small>남은금액 {money(phase.inkindBudget - allInkind)}</small>
            </article>
            <article>
              <span>연차 계속비(현금)</span>
              <strong>{money(allCarryover)}</strong>
              <small>입력한 비목에서만 사용</small>
            </article>
            <article>
              <span>집행 완료액</span>
              <strong>{money(executed)}</strong>
              <small>인건비 + 사업비 집행완료금액</small>
            </article>
            <article>
              <span>전체 집행률</span>
              <strong>{pct(rate)}</strong>
              <div className="expense-meter">
                <i
                  style={{
                    width: `${Number.isFinite(rate) ? Math.min(100, Math.max(0, rate)) : 0}%`,
                  }}
                />
              </div>
            </article>
          </div>
        </fieldset>
      </div>
      <fieldset className="revision-editable" disabled={readOnly}>
        <div className="expense-grid-scroll">
          <table className="expense-grid-v8">
            <colgroup>
              {widths.map((width, index) => (
                <col key={index} style={{ width: `${width}%` }} />
              ))}
            </colgroup>
            <thead>
              <tr>
                {[
                  "비목",
                  "집행 내역",
                  "현금",
                  "현물",
                  "계속비(현금)",
                  "집행 / 증빙",
                  "메모",
                  "삭제",
                ].map((label, index) => (
                  <th className="resizable-head" key={label}>
                    {label}
                    {index < 7 && (
                      <button
                        type="button"
                        className="table-resize-handle"
                        aria-label={`${label} 열 너비 조정`}
                        onPointerDown={(event) => resize(index, event)}
                        onDoubleClick={() => setWidths(defaultWidths)}
                      />
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            {categories.map((category, index) => {
              const lines = phaseLines.filter(
                  (line) => line.category === category.key,
                ),
                isLabor = category.key === "labor",
                showDirect = split && !category.direct && index > 0;
              return (
                <tbody className="expense-category" key={category.key}>
                  {showDirect &&
                    summaryRow(
                      "직접비",
                      "direct-summary",
                      directCash,
                      directInkind,
                      directCarryover,
                    )}
                  {isLabor ? (
                    <tr className="labor-expense-row">
                      <td className="category-name-cell">인건비</td>
                      <td className="detail-cell">인건비 합계 금액</td>
                      <td
                        className={`money-entry-cell ${changed("labor-budget", activePhaseId, "laborCashBudget")}`}
                      >
                        <MoneyEditor
                          value={laborBudgetCash}
                          onChange={(value) =>
                            patchPhase({ laborCashBudget: value })
                          }
                        />
                      </td>
                      <td
                        className={`money-entry-cell ${changed("labor-budget", activePhaseId, "laborInkindBudget")}`}
                      >
                        <MoneyEditor
                          value={laborBudgetInkind}
                          onChange={(value) =>
                            patchPhase({ laborInkindBudget: value })
                          }
                        />
                      </td>
                      <td
                        className={`money-entry-cell ${changed("labor-budget", activePhaseId, "laborCarryoverCashBudget")}`}
                      >
                        <MoneyEditor
                          value={laborCarryover}
                          onChange={(value) =>
                            patchPhase({ laborCarryoverCashBudget: value })
                          }
                        />
                      </td>
                      <td className="center-cell">
                        <span className="labor-expense-rate">
                          <b>{pct(laborRate)}</b>
                          <small>{money(executedLabor)} 집행</small>
                        </span>
                      </td>
                      <td></td>
                      <td></td>
                    </tr>
                  ) : (
                    <>
                      {lines.map((line, lineIndex) => (
                        <tr
                          className={`${line.executed ? "executed-row" : ""} ${highlight("expense-line", line.id, "status") ? "revision-row-changed" : ""}`}
                          key={line.id}
                        >
                          {lineIndex === 0 && (
                            <td
                              className="category-merged"
                              rowSpan={lines.length + 1}
                            >
                              <b>{category.name}</b>
                              <button onClick={() => add(category.key)}>
                                + 내역 추가
                              </button>
                            </td>
                          )}
                          <td
                            className={`detail-cell ${changed("expense-line", line.id, "title") || changed("expense-line", line.id, "category") || changed("expense-line", line.id, "phaseId")}`}
                          >
                            <input
                              className="detail-input"
                              value={line.title}
                              onChange={(e) =>
                                edit(line.id, { title: e.target.value })
                              }
                            />
                          </td>
                          <td
                            className={`money-entry-cell ${changed("expense-line", line.id, "cash")}`}
                          >
                            <MoneyEditor
                              value={line.cash}
                              onChange={(value) =>
                                edit(line.id, { cash: value })
                              }
                            />
                          </td>
                          <td
                            className={`money-entry-cell ${changed("expense-line", line.id, "inkind")}`}
                          >
                            <MoneyEditor
                              disabled={!category.inkind}
                              value={line.inkind}
                              onChange={(value) =>
                                edit(line.id, { inkind: value })
                              }
                            />
                          </td>
                          <td
                            className={`money-entry-cell ${changed("expense-line", line.id, "carryoverCash")}`}
                          >
                            <MoneyEditor
                              value={line.carryoverCash || 0}
                              onChange={(value) =>
                                edit(line.id, { carryoverCash: value })
                              }
                            />
                          </td>
                          <td className="center-cell">
                            <div className="execution-cell-v9">
                              <Box
                                className={changed(
                                  "expense-line",
                                  line.id,
                                  "executed",
                                )}
                                label="집행"
                                checked={line.executed}
                                onChange={(value) =>
                                  edit(line.id, { executed: value })
                                }
                              />
                              <Box
                                className={changed(
                                  "expense-line",
                                  line.id,
                                  "evidence",
                                )}
                                label="증빙"
                                checked={line.evidence}
                                onChange={(value) =>
                                  edit(line.id, { evidence: value })
                                }
                              />
                            </div>
                          </td>
                          <td
                            className={`memo-cell ${changed("expense-line", line.id, "memo")}`}
                          >
                            <button
                              className="memo-preview-v8"
                              aria-label="메모 수정"
                              onClick={() =>
                                setPopup({
                                  type: "line",
                                  projectId: project.id,
                                  id: line.id,
                                })
                              }
                            >
                              {line.memo
                                ? `${line.memo.slice(0, 10)}${line.memo.length > 10 ? "…" : ""}`
                                : ""}
                            </button>
                          </td>
                          <td className="center-cell">
                            <button
                              className="delete-v8"
                              title="행 삭제"
                              onClick={() => remove(line.id)}
                            >
                              🗑
                            </button>
                          </td>
                        </tr>
                      ))}
                      <tr className="category-summary">
                        {lines.length === 0 && (
                          <td className="category-merged">
                            <b>{category.name}</b>
                            <button onClick={() => add(category.key)}>
                              + 내역 추가
                            </button>
                          </td>
                        )}
                        <td className="summary-label">합계</td>
                        <td className="money-cell">
                          {money(sum(category.key, "cash"))}
                        </td>
                        <td className="money-cell">
                          {money(sum(category.key, "inkind"))}
                        </td>
                        <td className="money-cell">
                          {money(sum(category.key, "carryoverCash"))}
                        </td>
                        <td></td>
                        <td></td>
                        <td></td>
                      </tr>
                    </>
                  )}
                </tbody>
              );
            })}
            <tfoot>
              <tr className="total-label-row">
                <td></td>
                <td></td>
                <th>현금</th>
                <th>현물</th>
                <th>계속비(현금)</th>
                <td></td>
                <td></td>
                <td></td>
              </tr>
              {summaryRow(
                "전체",
                "grand-summary",
                allCash,
                allInkind,
                allCarryover,
              )}
            </tfoot>
          </table>
        </div>
      </fieldset>
    </>
  );
}
