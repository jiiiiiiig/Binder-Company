"use client";
import type { ReactNode } from "react";
import { pathKey, valueAt } from "../../collaboration";
import NotificationList from "../../notifications/NotificationList";
import { patchDescription } from "../data";
import { EmployeePopup } from "../dialogs/EmployeeDialog";
import { HiddenPopup } from "../dialogs/HiddenDialog";
import { MemoPopup } from "../dialogs/MemoDialog";
import { PeriodPopup } from "../dialogs/PeriodDialog";
import { ProjectPopup } from "../dialogs/ProjectDialog";
import { displayValue, formatActivityTime, percent } from "../format";
import { ActivityShell, EmptyActivity, PopupShell } from "../ui/Overlays";
import type { WorkspaceController } from "../useWorkspaceController";
type Props = {
  controller: Pick<
    WorkspaceController,
    | "activityPanel"
    | "baseData"
    | "completeNotification"
    | "conflictDialog"
    | "data"
    | "notificationView"
    | "popup"
    | "project"
    | "rateDetail"
    | "resolveConflicts"
    | "saveBusy"
    | "saveProjectDraft"
    | "setActivityPanel"
    | "setConflictDialog"
    | "setData"
    | "setEmployee"
    | "setNotificationView"
    | "setPopup"
    | "setRateDetail"
  >;
  title: ReactNode;
};
export default function WorkspaceOverlays({ controller, title }: Props) {
  const {
    activityPanel,
    baseData,
    completeNotification,
    conflictDialog,
    data,
    notificationView,
    popup,
    project,
    rateDetail,
    resolveConflicts,
    saveBusy,
    saveProjectDraft,
    setActivityPanel,
    setConflictDialog,
    setData,
    setEmployee,
    setNotificationView,
    setPopup,
    setRateDetail,
  } = controller;
  return (
    <>
      {activityPanel === "history" && (
        <ActivityShell
          title="변경 History"
          sub="최근 변경 500건을 보관합니다."
          close={() => setActivityPanel(null)}
        >
          <div className="activity-list">
            {(data.history || []).length === 0 ? (
              <EmptyActivity text="아직 기록된 변경이 없습니다." />
            ) : (
              (data.history || []).map((item) => (
                <article className="history-item" key={item.id}>
                  <span className="activity-kind">{item.category}</span>
                  <div>
                    <strong>{item.title}</strong>
                    <p>{item.detail}</p>
                    {item.details?.length ? (
                      <details className="history-details">
                        <summary>세부 변경 {item.details.length}건</summary>
                        {item.details.map((detail, index) => (
                          <small key={index}>{detail}</small>
                        ))}
                      </details>
                    ) : null}
                    <div className="history-meta">
                      <span className="history-actor">
                        {item.actorName ||
                          item.actorEmail ||
                          "기록자 정보 없음"}
                      </span>
                      {item.actorName &&
                        item.actorEmail &&
                        item.actorName !== item.actorEmail && (
                          <span>{item.actorEmail}</span>
                        )}
                    </div>
                    <time>
                      {formatActivityTime(item.updatedAt)}
                      {item.createdAt !== item.updatedAt
                        ? " · 연속 변경 묶음"
                        : ""}
                    </time>
                  </div>
                </article>
              ))
            )}
          </div>
        </ActivityShell>
      )}
      {activityPanel === "notifications" && (
        <ActivityShell
          title="알림"
          sub="완료한 알림도 삭제하지 않고 계속 확인할 수 있습니다."
          close={() => setActivityPanel(null)}
        >
          <NotificationList
            items={data.notifications || []}
            view={notificationView}
            onViewChange={setNotificationView}
            onComplete={completeNotification}
            formatTime={formatActivityTime}
          />
        </ActivityShell>
      )}
      {conflictDialog && (
        <PopupShell
          title="동시 수정 확인"
          close={() => setConflictDialog(null)}
        >
          <p className="conflict-intro">
            다른 사용자가 같은 항목을 먼저 저장했습니다. 항목별로 유지할 값을
            선택하세요. 겹치지 않은 변경사항은 자동으로 함께 저장됩니다.
          </p>
          <div className="conflict-list">
            {conflictDialog.conflicts.map((patch, index) => {
              const key = pathKey(patch.path),
                latestValue = valueAt(conflictDialog.latest, patch.path);
              return (
                <article key={key}>
                  <strong>
                    {index + 1}. {patchDescription(baseData, patch)}
                  </strong>
                  <label
                    className={
                      conflictDialog.choices[key] === "latest" ? "selected" : ""
                    }
                  >
                    <input
                      type="radio"
                      name={`conflict-${index}`}
                      checked={conflictDialog.choices[key] === "latest"}
                      onChange={() =>
                        setConflictDialog((dialog) =>
                          dialog
                            ? {
                                ...dialog,
                                choices: { ...dialog.choices, [key]: "latest" },
                              }
                            : dialog,
                        )
                      }
                    />
                    <span>최신 저장값 유지</span>
                    <b>{displayValue(latestValue)}</b>
                  </label>
                  <label
                    className={
                      conflictDialog.choices[key] === "mine" ? "selected" : ""
                    }
                  >
                    <input
                      type="radio"
                      name={`conflict-${index}`}
                      checked={conflictDialog.choices[key] === "mine"}
                      onChange={() =>
                        setConflictDialog((dialog) =>
                          dialog
                            ? {
                                ...dialog,
                                choices: { ...dialog.choices, [key]: "mine" },
                              }
                            : dialog,
                        )
                      }
                    />
                    <span>내 작성값 사용</span>
                    <b>{displayValue(patch.after)}</b>
                  </label>
                </article>
              );
            })}
          </div>
          <div className="modal-actions">
            <button className="ghost" onClick={() => setConflictDialog(null)}>
              취소
            </button>
            <button
              className="primary"
              disabled={saveBusy}
              onClick={resolveConflicts}
            >
              {saveBusy ? "저장 중…" : "선택대로 저장"}
            </button>
          </div>
        </PopupShell>
      )}
      {rateDetail && (
        <PopupShell
          title={`${rateDetail.employeeName} · ${rateDetail.month} 참여율`}
          close={() => setRateDetail(null)}
        >
          <div className="rate-detail-popup">
            {rateDetail.items.length ? (
              rateDetail.items.map((item, index) => (
                <div key={`${item.project}-${index}`}>
                  <strong>{item.project}</strong>
                  <span className={`kind ${item.kind}`}>{item.kind}</span>
                  <b>{percent(item.rate)}</b>
                </div>
              ))
            ) : (
              <p>이 달에 참여율이 입력된 과제가 없습니다.</p>
            )}
            {rateDetail.items.length > 0 && (
              <footer>
                <span>
                  현금 합계{" "}
                  <b>
                    {percent(
                      rateDetail.items
                        .filter((item) => item.kind === "현금")
                        .reduce((sum, item) => sum + item.rate, 0),
                    )}
                  </b>
                </span>
                <span>
                  현물 합계{" "}
                  <b>
                    {percent(
                      rateDetail.items
                        .filter((item) => item.kind === "현물")
                        .reduce((sum, item) => sum + item.rate, 0),
                    )}
                  </b>
                </span>
              </footer>
            )}
          </div>
        </PopupShell>
      )}
      {popup?.type === "employee" && (
        <EmployeePopup
          e={data.employees.find((e) => e.id === popup.id)!}
          existing={data.employees.map((e) => e.id)}
          save={(p) => {
            setEmployee(popup.id, p);
            setPopup(null);
          }}
          close={() => setPopup(null)}
          hide={() => {
            setEmployee(popup.id, { hidden: true });
            setPopup(null);
          }}
          remove={() => {
            setData((d) => ({
              ...d,
              employees: d.employees.filter((e) => e.id !== popup.id),
              projects: d.projects.map((p) => ({
                ...p,
                allocations: p.allocations.filter(
                  (a) => a.employeeId !== popup.id,
                ),
              })),
            }));
            setPopup(null);
          }}
        />
      )}
      {popup?.type === "hidden" && (
        <HiddenPopup
          employees={data.employees.filter((e) => e.hidden)}
          restore={(ids) => {
            setData((d) => ({
              ...d,
              employees: d.employees.map((e) =>
                ids.includes(e.id) ? { ...e, hidden: false } : e,
              ),
            }));
            setPopup(null);
          }}
          close={() => setPopup(null)}
        />
      )}
      {popup?.type === "project" &&
        (() => {
          const p =
            popup.draft || data.projects.find((x) => x.id === popup.projectId)!;
          return (
            <ProjectPopup
              key={p.id}
              project={p}
              baseProject={baseData.projects.find((x) => x.id === p.id)}
              save={(draft, opened, openedBase) =>
                saveProjectDraft(opened, draft, !!popup.draft, openedBase)
              }
              remove={() => {
                if (!popup.draft)
                  setData((d) => ({
                    ...d,
                    projects: d.projects.filter((x) => x.id !== p.id),
                  }));
                setPopup(null);
              }}
              close={() => setPopup(null)}
            />
          );
        })()}
      {popup?.type === "memo" &&
        (() => {
          const p =
            data.projects.find((x) => x.id === popup.projectId) || project;
          return (
            <MemoPopup
              title={
                popup.field === "agencyMemo"
                  ? "전문기관 연락처·메모"
                  : "회계법인 연락처·메모"
              }
              value={p[popup.field]}
              change={(v) =>
                setData((d) => ({
                  ...d,
                  projects: d.projects.map((x) =>
                    x.id === p.id ? { ...x, [popup.field]: v } : x,
                  ),
                }))
              }
              close={() => setPopup(null)}
            />
          );
        })()}
      {popup?.type === "line" &&
        (() => {
          const p =
            data.projects.find((x) => x.id === popup.projectId) || project;
          return (
            <MemoPopup
              title="집행(예정) 내역 메모"
              value={p.lines.find((l) => l.id === popup.id)?.memo || ""}
              change={(v) =>
                setData((d) => ({
                  ...d,
                  projects: d.projects.map((x) =>
                    x.id === p.id
                      ? {
                          ...x,
                          lines: x.lines.map((l) =>
                            l.id === popup.id ? { ...l, memo: v } : l,
                          ),
                        }
                      : x,
                  ),
                }))
              }
              close={() => setPopup(null)}
            />
          );
        })()}
      {popup?.type === "period" &&
        (() => {
          const p = data.projects.find((x) => x.id === popup.projectId)!;
          return (
            <PeriodPopup
              project={p}
              save={(phases) => {
                setData((d) => ({
                  ...d,
                  projects: d.projects.map((x) =>
                    x.id === p.id
                      ? {
                          ...x,
                          phases,
                          start: phases[0]?.start || x.start,
                          end: phases.at(-1)?.end || x.end,
                        }
                      : x,
                  ),
                }));
                setPopup(null);
              }}
              close={() => setPopup(null)}
            />
          );
        })()}
    </>
  );
}
