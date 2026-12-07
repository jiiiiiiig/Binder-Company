"use client";
import type { ReactNode } from "react";
import ProjectExpenses from "../../ProjectExpenses";
import ResearcherPanel from "../../hr/ResearcherPanel";
import YouthPanel from "../../hr/YouthPanel";
import {
  allocationKindForMonth,
  allocationKindForPhase,
  participationRateForMonth,
} from "../../participation";
import Grid from "../../TimelineGrid";
import WorkspaceRevisionHistory, {
  RevisionButton,
} from "../../WorkspaceRevisionHistory";
import { emptyRates } from "../calendar";
import { active, inRange } from "../data";
import { percent, tk, won } from "../format";
import type { Employee, Kind, MonthlyKind } from "../model";
import { Budget, Check, ProjectSelect, RateInput } from "../ui/Fields";
import type { WorkspaceController } from "../useWorkspaceController";
type Props = {
  controller: Pick<
    WorkspaceController,
    | "baseUpdatedAt"
    | "closeRevisionHistory"
    | "data"
    | "dbLoaded"
    | "dirty"
    | "hasProject"
    | "highlight"
    | "hr"
    | "hrDirty"
    | "inHistory"
    | "laborBudgetTotal"
    | "laborByEmployee"
    | "laborExecutedTotal"
    | "laborPhase"
    | "laborTotals"
    | "navigateAfterSave"
    | "openActivityPanel"
    | "openRevisionHistory"
    | "patchPhase"
    | "patchProject"
    | "ph"
    | "project"
    | "remoteNotice"
    | "restoreMessage"
    | "restorePageVersion"
    | "revisionScope"
    | "saveBusy"
    | "selectedPhaseId"
    | "selectedVersion"
    | "setAlloc"
    | "setAllocationMode"
    | "setMonthKind"
    | "setPid"
    | "setPopup"
    | "setRate"
    | "setRestoreMessage"
    | "setRevisionPhaseIndex"
    | "setSelectedVersionId"
    | "setTab"
    | "tab"
    | "versionPreview"
    | "versions"
    | "viewer"
    | "visible"
  >;
  person: (
    employee: Employee,
    muted?: boolean,
    phaseTotal?: number,
  ) => ReactNode;
  title: ReactNode;
};
export default function ProjectLaborView({ controller, person, title }: Props) {
  const {
    baseUpdatedAt,
    closeRevisionHistory,
    data,
    dbLoaded,
    dirty,
    hasProject,
    highlight,
    hr,
    hrDirty,
    inHistory,
    laborBudgetTotal,
    laborByEmployee,
    laborExecutedTotal,
    laborPhase,
    laborTotals,
    navigateAfterSave,
    openActivityPanel,
    openRevisionHistory,
    patchPhase,
    patchProject,
    ph,
    project,
    remoteNotice,
    restoreMessage,
    restorePageVersion,
    revisionScope,
    saveBusy,
    selectedPhaseId,
    selectedVersion,
    setAlloc,
    setAllocationMode,
    setMonthKind,
    setPid,
    setPopup,
    setRate,
    setRestoreMessage,
    setRevisionPhaseIndex,
    setSelectedVersionId,
    setTab,
    tab,
    versionPreview,
    versions,
    viewer,
    visible,
  } = controller;
  if (!viewer) return null;
  return (
    <>
      {!hasProject && (tab === "labor" || tab === "expenses") && (
        <section className="section">
          <h2>등록된 과제가 없습니다</h2>
          <p>
            과제정보에서 첫 과제를 등록하면 인건비와 사업비를 관리할 수
            있습니다.
          </p>
          <button className="primary" onClick={() => setTab("projects")}>
            과제정보 열기
          </button>
        </section>
      )}
      {hasProject && (tab === "labor" || tab === "expenses") && (
        <>
          <section
            className={inHistory ? "workspace-with-revisions" : undefined}
          >
            <div className="revision-workspace">
              {inHistory && selectedVersion && (
                <p className="revision-preview-note" role="status">
                  {versionPreview
                    ? "저장 시점의 입력값입니다. 노란색은 선택한 저장에서 바뀐 칸입니다. 합계는 현재 급여·보험 자료로 계산합니다."
                    : "현재 저장값을 표시하고 있습니다. 선택한 기록의 변경 내용은 이력에서 확인할 수 있습니다."}
                </p>
              )}
              {tab === "labor" ? (
                <>
                  <div className="project-workspace-sticky labor-workspace-header">
                    <ProjectSelect
                      projects={visible}
                      value={project.id}
                      onChange={(value) =>
                        navigateAfterSave(() => setPid(value))
                      }
                    />
                    {title}
                    {!inHistory && (
                      <div className="revision-workspace-toolbar">
                        <RevisionButton
                          onClick={() =>
                            openRevisionHistory({
                              projectId: project.id,
                              area: "labor",
                              title: `${project.alias || project.name} · 인건비`,
                            })
                          }
                        />
                      </div>
                    )}
                    <fieldset
                      className="revision-editable"
                      disabled={inHistory || viewer.role === "viewer"}
                    >
                      <div className="budget-grid labor-budget-grid">
                        <Budget
                          label="연차 인건비 현금 예산"
                          budget={ph.laborCashBudget ?? ph.cashBudget}
                          planned={laborTotals.cash}
                          unit="원"
                          onChange={(v) => patchPhase({ laborCashBudget: v })}
                          highlighted={highlight(
                            "labor-budget",
                            selectedPhaseId,
                            "laborCashBudget",
                          )}
                        />
                        <Budget
                          label="연차 인건비 현물 예산"
                          budget={ph.laborInkindBudget ?? ph.inkindBudget}
                          planned={laborTotals.inkind}
                          unit="원"
                          onChange={(v) => patchPhase({ laborInkindBudget: v })}
                          highlighted={highlight(
                            "labor-budget",
                            selectedPhaseId,
                            "laborInkindBudget",
                          )}
                        />
                        <article className="budget labor-execution-card">
                          <b>인건비 집행률</b>
                          <div className="execution-rate-value">
                            {Number.isFinite(laborExecutedTotal)
                              ? percent(
                                  (laborExecutedTotal /
                                    (laborBudgetTotal || 1)) *
                                    100,
                                )
                              : "—"}
                          </div>
                          <div className="progress">
                            <i
                              style={{
                                width: `${Number.isFinite(laborExecutedTotal) ? Math.max(0, Math.min(100, (laborExecutedTotal / (laborBudgetTotal || 1)) * 100)) : 0}%`,
                              }}
                            />
                          </div>
                          <div>
                            {Number.isFinite(laborExecutedTotal)
                              ? `${won(laborExecutedTotal)} 집행완료`
                              : ""}
                          </div>
                        </article>
                      </div>
                      <div className="labor-section-label">
                        <h3>참여인력 및 참여율</h3>
                        <small>
                          현금·현물·MIX를 선택한 뒤 참여율을 입력하세요.
                        </small>
                      </div>
                    </fieldset>
                  </div>
                  <fieldset
                    className="revision-editable"
                    disabled={inHistory || viewer.role === "viewer"}
                  >
                    <div className="labor-grid">
                      <Grid
                        layoutKey="labor"
                        focusYear={Number(ph.start.slice(0, 4))}
                        monthKeys={laborPhase.map((month) => month.k)}
                        heads={[
                          "구분",
                          "직원",
                          <>
                            청년
                            <br />
                            신규
                          </>,
                          ...laborPhase.map((month) => {
                            const k = month.k;
                            return (
                              <span className="labor-month-head" key={k}>
                                {Number(k.slice(5))}월
                                <small>
                                  <Check
                                    label={`현금 ${project.laborMethod === "actual-insurance" ? (Number.isFinite(month.cash) ? won(month.cash) : "—") : tk(month.cash / 1000)}`}
                                    highlighted={highlight(
                                      "labor-budget",
                                      selectedPhaseId,
                                      "cash",
                                      k,
                                    )}
                                    disabled={
                                      !ph.laborChecks[k]?.cash &&
                                      !Number.isFinite(month.executedCash)
                                    }
                                    checked={!!ph.laborChecks[k]?.cash}
                                    onChange={(v) =>
                                      patchPhase({
                                        laborChecks: {
                                          ...ph.laborChecks,
                                          [k]: {
                                            cash: v,
                                            inkind: !!ph.laborChecks[k]?.inkind,
                                          },
                                        },
                                      })
                                    }
                                  />
                                  <Check
                                    label={`현물 ${project.laborMethod === "actual-insurance" ? (Number.isFinite(month.inkind) ? won(month.inkind) : "—") : tk(month.inkind / 1000)}`}
                                    highlighted={highlight(
                                      "labor-budget",
                                      selectedPhaseId,
                                      "inkind",
                                      k,
                                    )}
                                    disabled={
                                      !ph.laborChecks[k]?.inkind &&
                                      !Number.isFinite(month.executedInkind)
                                    }
                                    checked={!!ph.laborChecks[k]?.inkind}
                                    onChange={(v) =>
                                      patchPhase({
                                        laborChecks: {
                                          ...ph.laborChecks,
                                          [k]: {
                                            cash: !!ph.laborChecks[k]?.cash,
                                            inkind: v,
                                          },
                                        },
                                      })
                                    }
                                  />
                                </small>
                              </span>
                            );
                          }),
                        ]}
                      >
                        {data.employees
                          .filter((e) => !e.hidden)
                          .map((e) => {
                            const a = project.allocations.find(
                              (a) => a.employeeId === e.id,
                            ) || {
                              employeeId: e.id,
                              kind: "미참여" as Kind,
                              youthNew: false,
                              rates: emptyRates(),
                            };
                            const kind = allocationKindForPhase(
                              a,
                              selectedPhaseId,
                            );
                            const phaseTotal = laborPhase.reduce(
                              (sum, month) =>
                                sum +
                                (allocationKindForMonth(a, project, month.k) !==
                                  "미참여" &&
                                !a.excluded?.[month.k] &&
                                active(e, month.k)
                                  ? (laborByEmployee[e.id][month.k].amount ??
                                    NaN)
                                  : 0),
                              0,
                            );
                            return (
                              <tr key={e.id}>
                                <td
                                  className={`sticky labor-sticky-kind ${kind === "미참여" ? "disabled" : ""} ${highlight("labor-person", e.id, `phaseKind:${selectedPhaseId}`) || highlight("labor-person", e.id, "kind") ? "revision-changed" : ""}`}
                                >
                                  <select
                                    className={`kind ${kind}`}
                                    value={kind}
                                    aria-label={`${e.name} ${ph.label} 인건비 구분`}
                                    onChange={(x) =>
                                      setAllocationMode(
                                        e.id,
                                        x.target.value as Kind,
                                      )
                                    }
                                  >
                                    <option>현금</option>
                                    <option>현물</option>
                                    <option>MIX</option>
                                    <option>미참여</option>
                                  </select>
                                </td>
                                <th
                                  className={`sticky name labor-sticky-person ${kind === "미참여" ? "disabled" : ""} ${highlight("labor-person", e.id, "prohibited") ? "revision-changed" : ""}`}
                                >
                                  {person(e, kind === "미참여", phaseTotal)}
                                </th>
                                <td
                                  className={`${kind === "미참여" ? "disabled" : ""} ${highlight("labor-person", e.id, "youthNew") ? "revision-changed" : ""}`}
                                >
                                  {kind !== "미참여" && (
                                    <Check
                                      label=""
                                      checked={!!a.youthNew}
                                      onChange={(v) =>
                                        setAlloc(e.id, { youthNew: v })
                                      }
                                    />
                                  )}
                                </td>
                                {laborPhase.map(({ k }) =>
                                  kind === "미참여" ||
                                  !active(e, k) ||
                                  !inRange(k, ph.start, ph.end) ? (
                                    <td
                                      className={`disabled ${highlight("labor-person", e.id, undefined, k) ? "revision-changed" : ""}`}
                                      key={k}
                                    >
                                      —
                                    </td>
                                  ) : (
                                    <td
                                      className={`rate-cell ${a.excluded?.[k] ? "disabled" : ""} ${a.youthNew && !a.excluded?.[k] ? "youth-labor" : ""} ${highlight("labor-person", e.id, undefined, k) ? "revision-changed" : ""}`}
                                      key={k}
                                    >
                                      <button
                                        className={`month-exclude ${a.excluded?.[k] ? "on" : ""}`}
                                        title={
                                          a.excluded?.[k]
                                            ? "참여로 변경"
                                            : "이 달 미참여"
                                        }
                                        onClick={() =>
                                          setAlloc(e.id, {
                                            excluded: {
                                              ...a.excluded,
                                              [k]: !a.excluded?.[k],
                                            },
                                          })
                                        }
                                      >
                                        {a.excluded?.[k] ? "＋" : "−"}
                                      </button>
                                      {!a.excluded?.[k] && (
                                        <>
                                          <div className="rate-main">
                                            <RateInput
                                              value={participationRateForMonth(
                                                a,
                                                project,
                                                k,
                                              )}
                                              readOnly={!!a.youthNew}
                                              onChange={(value) =>
                                                setRate(e.id, k, value)
                                              }
                                            />
                                            <span>%</span>
                                          </div>
                                          <div
                                            className={`rate-meta ${kind === "MIX" ? "has-month-kind" : ""}`}
                                          >
                                            {kind === "MIX" && (
                                              <select
                                                className={`month-kind ${allocationKindForMonth(a, project, k)}`}
                                                aria-label={`${e.name} ${k} 현금 현물 구분`}
                                                value={
                                                  allocationKindForMonth(
                                                    a,
                                                    project,
                                                    k,
                                                  ) === "현물"
                                                    ? "현물"
                                                    : "현금"
                                                }
                                                onChange={(event) =>
                                                  setMonthKind(
                                                    e.id,
                                                    k,
                                                    event.target
                                                      .value as MonthlyKind,
                                                  )
                                                }
                                              >
                                                <option>현금</option>
                                                <option>현물</option>
                                              </select>
                                            )}
                                            <small
                                              title={laborByEmployee[e.id][
                                                k
                                              ].issues.join(" · ")}
                                            >
                                              {project.laborMethod ===
                                              "actual-insurance"
                                                ? laborByEmployee[e.id][k]
                                                    .amount === null
                                                  ? "—"
                                                  : `${won(laborByEmployee[e.id][k].amount!)}${laborByEmployee[e.id][k].forecast ? " · 예측" : ""}`
                                                : `${tk((laborByEmployee[e.id][k].amount ?? NaN) / 1000)}천원`}
                                            </small>
                                            {project.laborMethod ===
                                              "actual-insurance" &&
                                              laborByEmployee[e.id][k]
                                                .amount === null && (
                                                <small className="hr-error">
                                                  {hr.refreshPending
                                                    ? "보험·급여자료 확인 필요"
                                                    : laborByEmployee[e.id][k]
                                                        .issues[0]}
                                                </small>
                                              )}
                                          </div>
                                        </>
                                      )}
                                    </td>
                                  ),
                                )}
                              </tr>
                            );
                          })}
                      </Grid>
                    </div>
                  </fieldset>
                  {!inHistory && viewer.role !== "viewer" && (
                    <ResearcherPanel
                      project={project}
                      phase={ph}
                      employees={data.employees}
                      notices={hr.notices}
                      profiles={hr.profiles}
                      identityIssues={hr.identityIssues}
                      dataPending={hr.refreshPending}
                      unsaved={dirty || !!remoteNotice}
                    />
                  )}
                  <div
                    className={
                      highlight("labor-settings", project.id, "youthSlots")
                        ? "revision-changed"
                        : undefined
                    }
                  >
                    <YouthPanel
                      project={project}
                      employees={data.employees}
                      projects={data.projects}
                      readOnly={inHistory || viewer.role === "viewer"}
                      onChange={(youthSlots) => patchProject({ youthSlots })}
                    />
                  </div>
                </>
              ) : (
                <>
                  <ProjectExpenses
                    header={
                      <>
                        <ProjectSelect
                          projects={visible}
                          value={project.id}
                          onChange={(value) =>
                            navigateAfterSave(() => setPid(value))
                          }
                        />
                        {title}
                      </>
                    }
                    project={project}
                    phase={ph}
                    labor={laborPhase}
                    patchProject={patchProject}
                    patchPhase={patchPhase}
                    setPopup={setPopup}
                    historyButton={
                      !inHistory && (
                        <RevisionButton
                          onClick={() =>
                            openRevisionHistory({
                              projectId: project.id,
                              area: "expense",
                              title: `${project.alias || project.name} · 사업비`,
                            })
                          }
                        />
                      )
                    }
                    highlight={highlight}
                    readOnly={inHistory || viewer.role === "viewer"}
                  />
                </>
              )}
            </div>
            {inHistory && (
              <WorkspaceRevisionHistory
                title={revisionScope!.title}
                versions={versions}
                selected={selectedVersion}
                onSelect={(id) => {
                  setSelectedVersionId(id);
                  setRevisionPhaseIndex(null);
                  setRestoreMessage("");
                }}
                onClose={closeRevisionHistory}
                onOpenSummary={() => openActivityPanel("history")}
                canEdit={viewer.role !== "viewer" && dbLoaded}
                canRestore={!!versionPreview?.patches.length}
                dirty={dirty || hrDirty}
                restorable={!!versionPreview}
                partialLegacy={!!versionPreview?.partialLegacy}
                busy={saveBusy}
                revisionStamp={baseUpdatedAt}
                restoreMessage={restoreMessage}
                onRestore={() => void restorePageVersion()}
              />
            )}
          </section>
        </>
      )}
    </>
  );
}
