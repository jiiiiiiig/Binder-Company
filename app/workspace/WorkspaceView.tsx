"use client";
import DemoLogin from "../DemoLogin";
import ModuleNav from "../ModuleNav";
import BrandMark from "../ui/BrandMark";
import WorkspaceHeading from "../ui/WorkspaceHeading";
import WorkspaceLoading from "../ui/WorkspaceLoading";
import WorkspaceNav from "../ui/WorkspaceNav";
import { pageLabels } from "./data";
import { tk, won } from "./format";
import type { Employee } from "./model";
import type { WorkspaceController } from "./useWorkspaceController";
import InsuranceViews from "./views/InsuranceViews";
import ParticipationView from "./views/ParticipationView";
import { ProjectInfoTable } from "./views/ProjectInfoTable";
import ProjectLaborView from "./views/ProjectLaborView";
import SalaryView from "./views/SalaryView";
import WorkspaceOverlays from "./views/WorkspaceOverlays";
export default function WorkspaceView({
  controller,
}: {
  controller: WorkspaceController;
}) {
  const {
    accessOwner,
    authError,
    authReady,
    connectionRetryRequired,
    data,
    dbLoaded,
    demoAuth,
    deniedEmail,
    dirty,
    discardChanges,
    displayPhaseIndex,
    hideCompletedProjects,
    hr,
    inHistory,
    navigateAfterSave,
    openActivityPanel,
    pendingPatches,
    project,
    remoteNotice,
    saveAttentionClass,
    saveBusy,
    saveCurrent,
    saved,
    setData,
    setHideCompletedProjects,
    setPhaseIndex,
    setPopup,
    setRevisionPhaseIndex,
    setTab,
    signIn,
    signOut,
    switchGoogleAccount,
    tab,
    unreadCount,
    versionPhaseChanged,
    viewer,
  } = controller;
  const person = (e: Employee, muted = false, phaseTotal?: number) => (
    <button
      className={`person ${muted ? "muted-person" : ""}`}
      onClick={() => setPopup({ type: "employee", id: e.id })}
    >
      <strong>{e.name}</strong>
      {phaseTotal !== undefined && (
        <small className="phase-total">
          연차 합계{" "}
          {Number.isFinite(phaseTotal)
            ? project.laborMethod === "actual-insurance"
              ? won(phaseTotal)
              : `${tk(phaseTotal / 1000)}천원`
            : "—"}
        </small>
      )}
    </button>
  );
  const title = (
    <div className="project-banner">
      <div className="project-banner-main">
        <button
          className="project-heading-button"
          disabled={inHistory}
          onClick={() => setPopup({ type: "project", projectId: project.id })}
        >
          <div className="project-summary-line project-name-line">
            <div className="project-title-inline">
              <h2>{project.alias}</h2>
              <span className={`status-badge s-${project.status}`}>
                {project.status}
              </span>
            </div>
          </div>
          <div className="project-summary-line">
            <p>
              {project.name} · {project.agency} · 전체 참여기간 {project.start}{" "}
              ~ {project.end}
            </p>
          </div>
        </button>
        {!inHistory && viewer?.role && viewer.role !== "viewer" && (
          <div
            className={`project-inline-save ${dirty ? "has-changes" : ""} ${remoteNotice ? "has-remote" : ""} ${saveAttentionClass}`}
          >
            <span>
              {remoteNotice
                ? "다른 사용자의 새 저장 있음"
                : dirty
                  ? `미저장 ${pendingPatches.length}건`
                  : "저장 완료"}
            </span>
            <div className="manual-save-actions">
              <button
                className="ghost"
                disabled={!dirty || saveBusy}
                onClick={() => void discardChanges()}
              >
                취소
              </button>
              <button
                className="primary save-target"
                disabled={!dbLoaded || !dirty || saveBusy}
                onClick={() => void saveCurrent()}
              >
                {saveBusy ? "확인 중…" : "저장"}
              </button>
            </div>
          </div>
        )}
      </div>
      <label className="project-phase-picker">
        <select
          aria-label="과제 연차"
          value={displayPhaseIndex}
          onChange={(e) => {
            const index = Number(e.target.value);
            if (inHistory) setRevisionPhaseIndex(index);
            else navigateAfterSave(() => setPhaseIndex(index));
          }}
        >
          {project.phases.map((x, i) => (
            <option value={i} key={i}>
              {x.stage ? `${x.stage}-${x.label}` : x.label} ({x.start}~{x.end})
              {versionPhaseChanged(x, i) ? " · 변경 있음" : ""}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
  const brand = (auth = false) => (
    <div className={`brand-lockup${auth ? " auth-brand" : ""}`}>
      <BrandMark className="brand-symbol" />
      <h1 className="brand-title">
        <span>과제관리시스템</span>
        <strong>
          BINDER <em>바인더</em>
        </strong>
      </h1>
    </div>
  );
  if (!authReady)
    return (
      <main className="auth-page">
        <section className="auth-card">
          {brand(true)}
          <p>안전한 연결을 확인하고 있습니다.</p>
        </section>
      </main>
    );
  if (deniedEmail)
    return (
      <main className="auth-page">
        <section className="auth-card">
          {brand(true)}
          <h2>접근 권한이 없습니다</h2>
          <p>
            {deniedEmail}
            <br />
            관리자에게 바인더 허용 명단 등록을 요청하세요.
          </p>
          <button className="google-login" onClick={switchGoogleAccount}>
            <b>G</b> 다른 Google 계정 선택
          </button>
        </section>
      </main>
    );
  if (!viewer)
    return (
      <main className="auth-page">
        <section className="auth-card">
          {brand(true)}
          <p>
            {connectionRetryRequired
              ? "연결을 완료하지 못했습니다."
              : demoAuth
                ? "예시 데이터로 체험하는 데모입니다."
                : "회사에서 허용한 Google 계정을 선택해 로그인하세요."}
          </p>
          {authError && (
            <div className="auth-error" role="alert">
              {authError}
            </div>
          )}
          {connectionRetryRequired ? (
            <button
              className="google-login"
              onClick={() => window.location.reload()}
            >
              연결 다시 확인
            </button>
          ) : (
            <>
              {!demoAuth && (
                <button className="google-login" onClick={signIn}>
                  <b>G</b> Google 계정 선택하여 로그인
                </button>
              )}
              {!demoAuth && (
                <small>로그인할 때마다 계정 선택창이 표시됩니다.</small>
              )}
              <DemoLogin />
            </>
          )}
        </section>
      </main>
    );
  return (
    <main
      className={`binder-workspace ${viewer.role === "viewer" ? "read-only" : ""}`}
      aria-busy={!dbLoaded}
    >
      <header className="topbar">
        <WorkspaceHeading area="HR·과제관리" title={pageLabels[tab]} />
        <div className="header-actions">
          <span className="status">
            <i />
            {saved}
          </span>
          {viewer && (
            <div className="viewer-chip">
              <span>{viewer.displayName.slice(0, 1).toUpperCase()}</span>
              <div>
                <strong>{viewer.displayName}</strong>
                <small>
                  {viewer.email} ·{" "}
                  {viewer.role === "admin"
                    ? "관리자"
                    : viewer.role === "editor"
                      ? "수정 가능"
                      : "조회 전용"}
                </small>
              </div>
              <button type="button" onClick={signOut}>
                로그아웃
              </button>
            </div>
          )}
          <button
            className="activity-button"
            onClick={() => openActivityPanel("history")}
          >
            History
          </button>
          <button
            className="activity-button notification-button"
            onClick={() => openActivityPanel("notifications")}
          >
            알림
            {unreadCount > 0 && <b>{unreadCount > 99 ? "99+" : unreadCount}</b>}
          </button>
        </div>
      </header>
      <ModuleNav
        active="hr"
        email={viewer.email}
        settingsAllowed={accessOwner}
        onNavigate={(href) =>
          navigateAfterSave(() => {
            if (href !== "/") window.location.assign(href);
          })
        }
      />
      <WorkspaceNav
        selected={tab}
        readOnly={viewer.role === "viewer"}
        onSelect={(next) => navigateAfterSave(() => setTab(next))}
      />
      <WorkspaceLoading busy={!dbLoaded} />

      {viewer.role !== "viewer" &&
        ["salary", "rates", "labor", "expenses"].includes(tab) &&
        hr.error && (
          <div className="hr-error" role="alert">
            {hr.error}{" "}
            <button className="ghost" onClick={hr.refresh}>
              보험·급여자료 다시 확인
            </button>
          </div>
        )}

      {tab !== "access" &&
        tab !== "insurance" &&
        tab !== "payroll" &&
        tab !== "labor" &&
        tab !== "expenses" &&
        viewer.role !== "viewer" && (
          <div
            className={`manual-save-bar ${dirty ? "has-changes" : ""} ${remoteNotice ? "has-remote" : ""} ${saveAttentionClass}`}
          >
            <div>
              <strong>{pageLabels[tab]} 수기 저장</strong>
              <span>
                {!dbLoaded
                  ? "DB 데이터를 정상적으로 불러오지 못해 저장이 차단되었습니다."
                  : remoteNotice
                    ? "다른 사용자가 새로 저장했습니다. 내 변경사항 저장 시 겹치는 항목을 확인합니다."
                    : dirty
                      ? `저장하지 않은 변경사항 ${pendingPatches.length}건`
                      : `최신 저장값과 동일합니다.`}
              </span>
            </div>
            <div className="manual-save-actions">
              <button
                className="ghost"
                disabled={!dirty || saveBusy}
                onClick={discardChanges}
              >
                수정 취소
              </button>
              <button
                className="primary save-target"
                disabled={!dbLoaded || !dirty || saveBusy}
                onClick={saveCurrent}
              >
                {saveBusy
                  ? "확인 중…"
                  : `변경사항 ${pendingPatches.length}건 저장`}
              </button>
            </div>
          </div>
        )}

      <SalaryView controller={controller} person={person} title={title} />

      <ParticipationView
        controller={controller}
        person={person}
        title={title}
      />

      <ProjectLaborView controller={controller} person={person} title={title} />

      {tab === "projects" && (
        <ProjectInfoTable
          data={data}
          setData={setData}
          setPopup={setPopup}
          hideCompleted={hideCompletedProjects}
          onToggleCompleted={() => setHideCompletedProjects((value) => !value)}
          onOpenSummary={() => openActivityPanel("history")}
        />
      )}
      <InsuranceViews controller={controller} />

      <WorkspaceOverlays controller={controller} title={title} />
    </main>
  );
}
