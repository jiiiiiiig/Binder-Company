"use client";
import {createMutationClock} from "../mutation-clock";
import type * as React from "react";
import { useEffect,useLayoutEffect,useSyncExternalStore,useMemo,useRef,useState } from "react";
import { diffData } from "../collaboration";
import { startConnectionPoll } from "../connection-poll";
import { isDemoLoginEnvironment } from "../DemoLogin";
import { emptyWorkspaceProject } from "../empty-workspace";
import { useInsurance } from "../hr/useInsurance";
import { useLaborRead } from "../hr/useLaborRead";
import { unreadNotificationCount } from "../notifications/model";
import { closestPeriodIndex } from "../phase-selection";
import { sortProjects } from "../project-order";
import { supabase } from "../supabase";
import { timelineMonths } from "../timeline";
import { useAccessOwner } from "../useAccessOwner";
import {
pageVersions,
previewPageVersion,
revisionHighlights,
} from "../workspace-restore";
import type { RevisionScope } from "../workspace-revisions";
import { createWorkspaceAuthActions } from "./auth-actions";
import { createWorkspaceCalculations } from "./calculations";
import { DATA_START_YEAR,ym } from "./calendar";
import {
inRange,
sortEmployees,
syncNotifications,
withoutHistory,
} from "./data";
import { initial } from "./demo-data";
import { useWorkspaceEdits } from "./edits";
import { loadStoredData } from "./load";
import type { Data,Phase,Popup,Project,RateDetailPopup } from "./model";
import { useWorkspaceSaveActions } from "./saving";
import { useWorkspaceConnection } from "./useWorkspaceConnection";
import { useWorkspaceState } from "./useWorkspaceState";
export function useWorkspaceController() {
  const demoAuth = isDemoLoginEnvironment();
  const initialData = useMemo(
    () => syncNotifications({ ...initial, history: [], notifications: [] }),
    [],
  );
  const {
    draftData,
    rawSetData,
    baseData,
    setBaseData,
    baseUpdatedAt,
    setBaseUpdatedAt,
    dbLoaded,
    setDbLoaded,
    remoteNotice,
    setRemoteNotice,
    saveBusy,
    setSaveBusy,
    accessDirty,
    hrDirty,
    setHrDirty,
    saveNudge,
    setSaveNudge,
    conflictDialog,
    setConflictDialog,
    tab,
    setTab,
    hideCompletedProjects,
    setHideCompletedProjects,
    year,
    pid,
    setPidState,
    projectPreferenceReady,
    setProjectPreferenceReady,
    phaseIndex,
    setPhaseIndex,
    includeApplying,
    setIncludeApplying,
    popup,
    setPopupState,
    rateDetail,
    setRateDetail,
    activityPanel,
    setActivityPanel,
    revisionScope,
    setRevisionScope,
    selectedVersionId,
    setSelectedVersionId,
    revisionPhaseIndex,
    setRevisionPhaseIndex,
    restoreMessage,
    setRestoreMessage,
    notificationView,
    setNotificationView,
    viewer,
    setViewer,
    deniedEmail,
    setDeniedEmail,
    authError,
    setAuthError,
    connectionRetryRequired,
    setConnectionRetryRequired,
    authReady,
    setAuthReady,
    saved,
    setSaved,
  } = useWorkspaceState(initialData);
  const versions = useMemo(
    () =>
      revisionScope ? pageVersions(baseData.history ?? [], revisionScope) : [],
    [baseData.history, revisionScope],
  );
  const selectedVersion =
    versions.find((version) => version.id === selectedVersionId) ?? null;
  const versionPreview = useMemo(
    () =>
      revisionScope && selectedVersion
        ? previewPageVersion(
            baseData,
            baseData.history ?? [],
            revisionScope,
            selectedVersion.id,
          )
        : null,
    [baseData, revisionScope, selectedVersion],
  );
  const highlight = useMemo(
    () =>
      revisionHighlights(versionPreview ? (selectedVersion?.items ?? []) : []),
    [selectedVersion, versionPreview],
  );
  const inHistory = revisionScope !== null;
  const data = inHistory ? (versionPreview?.data ?? baseData) : draftData;
  const hr = useInsurance(viewer, draftData.employees);
  const remoteLabor = useLaborRead(viewer?.role === "viewer", baseUpdatedAt);
  const workspaceData = useRef(draftData);
  useLayoutEffect(()=>{workspaceData.current = draftData;},[draftData]);
  const employeeNumberReservation = useRef(1);
  const saveInFlight = useRef(false);
  const [workspaceChanges]=useState(()=>createMutationClock());
  const renderedWorkspaceChanges=useSyncExternalStore(workspaceChanges.subscribe,workspaceChanges.getSnapshot,workspaceChanges.getSnapshot);
  const setPopup = (next: Popup) => {
    if (next) {
      setRateDetail(null);
      setActivityPanel(null);
      setConflictDialog(null);
    }
    setPopupState(next);
  };
  const openActivityPanel = (next: "history" | "notifications") => {
    setPopupState(null);
    setRateDetail(null);
    setConflictDialog(null);
    setActivityPanel(next);
  };
  const openRevisionHistory = (scope: RevisionScope) => {
    if (saveInFlight.current || !dbLoaded) return;
    setPopupState(null);
    setRateDetail(null);
    setActivityPanel(null);
    setConflictDialog(null);
    setRevisionScope(scope);
    setSelectedVersionId(
      pageVersions(baseData.history ?? [], scope)[0]?.id ?? null,
    );
    setRevisionPhaseIndex(null);
    setRestoreMessage("");
  };
  const closeRevisionHistory = () => {
    if (saveInFlight.current) return;
    setRevisionScope(null);
    setSelectedVersionId(null);
    setRevisionPhaseIndex(null);
    setRestoreMessage("");
  };
  const openRateDetail = (next: RateDetailPopup) => {
    setPopupState(null);
    setActivityPanel(null);
    setConflictDialog(null);
    setRateDetail(next);
  };
  const setData: React.Dispatch<React.SetStateAction<Data>> = (action) => {
    if (viewer?.role === "viewer" || inHistory) return;
    workspaceChanges.increment();
    rawSetData((before) => {
      const changed = typeof action === "function" ? action(before) : action;
      const next = { ...changed, employees: sortEmployees(changed.employees) };
      return syncNotifications({
        ...next,
        history: before.history || [],
        notifications: next.notifications || before.notifications || [],
      });
    });
  };
  useWorkspaceConnection({
    initialData,
    rawSetData,
    setAuthError,
    setAuthReady,
    setBaseData,
    setBaseUpdatedAt,
    setConnectionRetryRequired,
    setDbLoaded,
    setDeniedEmail,
    setRemoteNotice,
    setSaved,
    setViewer,
  });
  const pendingPatches = useMemo(
    () => diffData(withoutHistory(baseData), withoutHistory(draftData)),
    [baseData, draftData],
  );
  const dirty = pendingPatches.length > 0;
  const navigateAfterSave = (action: () => void) => {
    if (saveInFlight.current) return;
    if (dirty || hrDirty || (tab === "access" && accessDirty)) {
      setSaved("현재 페이지의 변경사항을 먼저 저장하거나 취소하세요");
      setSaveNudge((value) => value + 1);
      return;
    }
    closeRevisionHistory();
    action();
  };
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (dirty || accessDirty || hrDirty || saveInFlight.current) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [dirty, accessDirty, hrDirty]);
  useEffect(() => {
    if (
      !viewer ||
      !dbLoaded ||
      viewer.userId === "local-preview" ||
      !baseUpdatedAt
    )
      return;
    let active = true;
    const check = async (signal: AbortSignal) => {
      if (
        saveInFlight.current ||
        workspaceChanges.current !== renderedWorkspaceChanges
      )
        return;
      const canApply = () =>
        active &&
        !signal.aborted &&
        !saveInFlight.current &&
        workspaceChanges.current === renderedWorkspaceChanges;
      const { data: version } = await supabase
        .from("app_state")
        .select("updated_at")
        .eq("id", 1)
        .abortSignal(signal)
        .maybeSingle();
      if (
        !canApply() ||
        !version?.updated_at ||
        version.updated_at === baseUpdatedAt
      )
        return;
      if (dirty) {
        setRemoteNotice(version.updated_at);
        return;
      }
      const { data: row } = await supabase
        .from("app_state")
        .select("payload, updated_at")
        .eq("id", 1)
        .abortSignal(signal)
        .maybeSingle();
      if (
        !canApply() ||
        !row?.payload ||
        !row.updated_at ||
        row.updated_at === baseUpdatedAt
      )
        return;
      const loaded = await loadStoredData(row, viewer.role, signal);
      if (!loaded || !canApply()) return;
      rawSetData(loaded);
      setBaseData(loaded);
      setBaseUpdatedAt(row.updated_at);
      setRemoteNotice(null);
      setSaved("다른 사용자의 최신 저장 반영");
    };
    const stop = startConnectionPoll(check);
    return () => {
      active = false;
      stop();
    };
  }, [viewer, dbLoaded, baseUpdatedAt, dirty, renderedWorkspaceChanges,workspaceChanges,rawSetData,setBaseData,setBaseUpdatedAt,setRemoteNotice,setSaved]);
  useEffect(() => {
    setPidState(localStorage.getItem("binder:last-project") || "");
    setProjectPreferenceReady(true);
  }, [setPidState,setProjectPreferenceReady]);
  const hasProject = data.projects.length > 0;
  const visible = sortProjects(
      data.projects.filter((p) => p.status !== "탈락"),
    ),
    project: Project =
      visible.find((p) => p.id === pid) ||
      visible[0] ||
      data.projects[0] ||
      emptyWorkspaceProject(year),
    keys = timelineMonths(year, DATA_START_YEAR),
    currentMonth = ym(new Date().getFullYear(), new Date().getMonth() + 1),
    phaseRangeSignature = project.phases
      .map((item) => `${item.start}:${item.end}`)
      .join("|");
  const setPid = (value: string) => {
    setPidState(value);
    localStorage.setItem("binder:last-project", value);
  };
  useEffect(() => {
    if (projectPreferenceReady && hasProject && project?.id)
      localStorage.setItem("binder:last-project", project.id);
  }, [projectPreferenceReady, hasProject, project?.id]);
  useEffect(() => {
    setPhaseIndex(closestPeriodIndex(phaseRangeSignature.split("|").map(range=>{const [start,end]=range.split(":");return {start,end};}), currentMonth));
  }, [project.id, phaseRangeSignature, currentMonth,setPhaseIndex]);
  const versionPhaseChanged = (phase: Phase, index: number) => {
    const id = phase.id || `${project.id}-phase-${index + 1}`;
    return (
      selectedVersion?.items.some((item) => {
        if (item.group === "expense-budget" || item.group === "labor-budget")
          return item.itemId === id;
        if (item.group === "labor-person")
          return item.changes.some(
            (change) =>
              (!!change.month &&
                inRange(change.month, phase.start, phase.end)) ||
              change.field === `phaseKind:${id}` ||
              ["kind", "youthNew", "prohibited"].includes(change.field),
          );
        if (item.group === "expense-line") {
          const row = project.lines.find((line) => line.id === item.itemId);
          if (row) return (row.phaseId || project.phases[0]?.id) === id;
          const phaseChange = item.changes.find(
            (change) => change.field === "phaseId",
          );
          return (
            phaseChange?.before === phase.label ||
            phaseChange?.after === phase.label
          );
        }
        return false;
      }) ?? false
    );
  };
  const changedPhaseIndex = inHistory
    ? project.phases.findIndex(versionPhaseChanged)
    : -1;
  const displayPhaseIndex = inHistory
    ? (revisionPhaseIndex ??
      (changedPhaseIndex >= 0 ? changedPhaseIndex : phaseIndex))
    : phaseIndex;
  const ph = project.phases[displayPhaseIndex] || project.phases[0];
  const selectedPhaseId = ph.id || project.phases[0]?.id || "phase-1";
  const {
    rateSum,
    rateBreakdown,
    laborByEmployee,
    laborPhase,
    laborTotals,
    laborExecutedTotal,
    laborBudgetTotal,
    analysis,
  } = createWorkspaceCalculations({
    data,
    hr,
    includeApplying,
    keys,
    ph,
    project,
    remoteLabor,
    tab,
    viewer,
  });
  const saveAttentionClass = saveNudge ? `save-nudge-${saveNudge % 2}` : "";
  const {
    patchProject,
    patchPhase,
    setEmployee,
    salaryChange,
    setAlloc,
    setRate,
    setAllocationMode,
    setMonthKind,
    addEmployee,
  } = useWorkspaceEdits({
    dbLoaded,
    employeeNumberReservation,
    hr,
    inHistory,
    keys,
    ph,
    phaseIndex,
    project,
    saveInFlight,
    selectedPhaseId,
    setData,
    setPopup,
    setSaved,
    viewer,
    workspaceData,
    year,
  });
  const {
    saveProjectDraft,
    saveCurrent,
    restorePageVersion,
    resolveConflicts,
    discardChanges,
  } = useWorkspaceSaveActions({
    baseData,
    baseUpdatedAt,
    closeRevisionHistory,
    conflictDialog,
    dbLoaded,
    dirty,
    hrDirty,
    rawSetData,
    remoteNotice,
    revisionScope,
    saveInFlight,
    selectedVersion,
    setActivityPanel,
    setBaseData,
    setBaseUpdatedAt,
    setConflictDialog,
    setPopupState,
    setRateDetail,
    setRemoteNotice,
    setRestoreMessage,
    setSaveBusy,
    setSaved,
    tab,
    versionPreview,
    viewer,
    workspaceChanges,
    workspaceData,
  });
  const unreadCount = unreadNotificationCount(data.notifications || []);
  const completeNotification = (id: string) =>
    setData((d) => ({
      ...d,
      notifications: (d.notifications || []).map((n) =>
        n.id === id
          ? {
              ...n,
              readAt: n.readAt || new Date().toISOString(),
              completedAt: n.completedAt || new Date().toISOString(),
            }
          : n,
      ),
    }));
  const { signIn, switchGoogleAccount, signOut } = createWorkspaceAuthActions({
    setAuthError,
    setDeniedEmail,
    setViewer,
  });
  const accessOwner = useAccessOwner(viewer?.email);
  return {
    accessOwner,
    activityPanel,
    addEmployee,
    analysis,
    authError,
    authReady,
    baseData,
    baseUpdatedAt,
    closeRevisionHistory,
    completeNotification,
    conflictDialog,
    connectionRetryRequired,
    data,
    dbLoaded,
    demoAuth,
    deniedEmail,
    dirty,
    discardChanges,
    displayPhaseIndex,
    hasProject,
    hideCompletedProjects,
    highlight,
    hr,
    hrDirty,
    inHistory,
    includeApplying,
    keys,
    laborBudgetTotal,
    laborByEmployee,
    laborExecutedTotal,
    laborPhase,
    laborTotals,
    navigateAfterSave,
    notificationView,
    openActivityPanel,
    openRateDetail,
    openRevisionHistory,
    patchPhase,
    patchProject,
    pendingPatches,
    ph,
    popup,
    project,
    rateBreakdown,
    rateDetail,
    rateSum,
    remoteNotice,
    resolveConflicts,
    restoreMessage,
    restorePageVersion,
    revisionScope,
    salaryChange,
    saveAttentionClass,
    saveBusy,
    saveCurrent,
    saveProjectDraft,
    saved,
    selectedPhaseId,
    selectedVersion,
    setActivityPanel,
    setAlloc,
    setAllocationMode,
    setConflictDialog,
    setData,
    setEmployee,
    setHideCompletedProjects,
    setHrDirty,
    setIncludeApplying,
    setMonthKind,
    setNotificationView,
    setPhaseIndex,
    setPid,
    setPopup,
    setRate,
    setRateDetail,
    setRestoreMessage,
    setRevisionPhaseIndex,
    setSelectedVersionId,
    setTab,
    signIn,
    signOut,
    switchGoogleAccount,
    tab,
    unreadCount,
    versionPhaseChanged,
    versionPreview,
    versions,
    viewer,
    visible,
    year,
  };
}
export type WorkspaceController = ReturnType<typeof useWorkspaceController>;
