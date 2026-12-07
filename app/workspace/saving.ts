import type { DataPatch } from "../collaboration";
import { applyPatches, diffData, pathKey, valueAt } from "../collaboration";
import { collectProjectInfoRevisions } from "../project-info-history";
import {
  projectSavePatches,
  retainUnsubmittedDrafts,
  staleProjectEdits,
} from "../project-save";
import type { SaveAttempt } from "../save-attempt";
import {
  boundedSave,
  saveFailureMessage,
  saveProgressLabel,
  SaveRejectedError,
} from "../save-attempt";
import { supabase } from "../supabase";
import { collectPageChanges, previewPageVersion } from "../workspace-restore";
import { collectWorkspaceRevisions } from "../workspace-revisions";
import { saveWorkspace } from "../workspace-save";
import type { LiveWorkspaceContext } from "./context";
import {
  pageCategories,
  pageLabels,
  patchDescription,
  syncNotifications,
  withoutHistory,
} from "./data";
import { uid } from "./format";
import { loadStoredData } from "./load";
import type {
  Data,
  HistoryEntry,
  Project,
  WorkspaceSaveSnapshot,
} from "./model";
export function createWorkspaceSaveActions(
  context: Pick<
    LiveWorkspaceContext,
    | "baseData"
    | "baseUpdatedAt"
    | "closeRevisionHistory"
    | "conflictDialog"
    | "dbLoaded"
    | "dirty"
    | "hrDirty"
    | "rawSetData"
    | "remoteNotice"
    | "revisionScope"
    | "saveInFlight"
    | "selectedVersion"
    | "setActivityPanel"
    | "setBaseData"
    | "setBaseUpdatedAt"
    | "setConflictDialog"
    | "setPopupState"
    | "setRateDetail"
    | "setRemoteNotice"
    | "setRestoreMessage"
    | "setSaveBusy"
    | "setSaved"
    | "tab"
    | "versionPreview"
    | "viewer"
    | "workspaceChanges"
    | "workspaceData"
  >,
) {
  const {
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
  } = context;
  const runWorkspaceSave = async (
    operation: (attempt: SaveAttempt) => Promise<boolean>,
  ) => {
    if (saveInFlight.current) return false;
    saveInFlight.current = true;
    workspaceChanges.current++;
    setSaveBusy(true);
    try {
      return await boundedSave(operation, {
        onStage: (stage) => setSaved(saveProgressLabel(stage)),
      });
    } catch (error) {
      setSaved(saveFailureMessage(error));
      return false;
    } finally {
      saveInFlight.current = false;
      setSaveBusy(false);
    }
  };
  const commitPatches = async (
    latest: Data,
    updatedAt: string,
    patches: DataPatch[],
    submitted: WorkspaceSaveSnapshot,
    attempt: SaveAttempt,
    discarded: DataPatch[] = [],
    restoredFrom?: string,
  ) => {
    if (!viewer || !patches.length) return false;
    const keepDrafts = (savedData: Data) =>
      rawSetData((current) =>
        retainUnsubmittedDrafts(
          savedData,
          submitted.base,
          submitted.draft,
          current,
          [...patches, ...discarded],
        ),
      );
    const result = await saveWorkspace({
      initial: { data: latest, updatedAt },
      patches,
      attempt,
      strictVersion: !!restoredFrom,
      prepare: (current, pending, version) => {
        const changed = applyPatches({ ...current, history: [] }, pending);
        const now = new Date(
          Math.max(Date.now(), (Date.parse(version) || 0) + 1),
        ).toISOString();
        const details = pending
          .slice(0, 80)
          .map((patch) =>
            patchDescription(current, {
              ...patch,
              before: valueAt(current, patch.path),
            }),
          );
        if (pending.length > 80) details.push(`외 ${pending.length - 80}건`);
        const historyEntry: HistoryEntry = {
          id: uid("history"),
          createdAt: now,
          updatedAt: now,
          category: pageCategories[tab],
          title: `${pageLabels[tab]} ${restoredFrom ? "복원" : "저장"}`,
          detail: restoredFrom
            ? `선택한 저장 버전으로 ${pending.length}개 항목을 복원했습니다.`
            : `이 페이지에서 수정한 ${pending.length}건을 저장했습니다.`,
          details,
          target: `page-save:${tab}`,
          actorId: viewer.userId,
          actorName: viewer.displayName,
          actorEmail: viewer.email,
          revisions: [
            ...collectWorkspaceRevisions(current, changed),
            ...collectProjectInfoRevisions(current.projects, changed.projects),
          ],
          pageChanges: collectPageChanges(current, changed),
          ...(restoredFrom ? { restoredFrom } : {}),
        };
        return {
          data: syncNotifications({
            ...changed,
            history: [historyEntry, ...(current.history || [])].slice(0, 500),
          }),
          updatedAt: now,
        };
      },
      write: async (prepared, version) => {
        if (viewer.userId === "local-preview") return prepared.updatedAt;
        const { data: row, error } = await supabase
          .from("app_state")
          .update({
            payload: prepared.data,
            updated_at: prepared.updatedAt,
            updated_by: viewer.userId,
          })
          .eq("id", 1)
          .eq("updated_at", version)
          .select("updated_at")
          .abortSignal(attempt.signal)
          .maybeSingle();
        attempt.checkpoint();
        if (error) {
          if (error.code === "PT409") return null;
          throw new SaveRejectedError(
            error.code === "57014"
              ? "server-timeout"
              : error.code === "42501" || error.code === "PT403"
                ? "permission"
                : error.code === "PT412"
                  ? "client-update"
                  : error.code === "PT422"
                    ? "audit"
                    : "write",
          );
        }
        if (!row?.updated_at) return null;
        if (Date.parse(row.updated_at) !== Date.parse(prepared.updatedAt))
          throw new SaveRejectedError("write");
        return row.updated_at;
      },
      refresh: async () => {
        const { data: row, error } = await supabase
          .from("app_state")
          .select("payload, updated_at")
          .eq("id", 1)
          .abortSignal(attempt.signal)
          .maybeSingle();
        attempt.checkpoint();
        if (error || !row?.payload || !row.updated_at)
          throw new SaveRejectedError("latest");
        attempt.stage("settings");
        const loaded = await loadStoredData(row, viewer.role, attempt.signal);
        attempt.checkpoint();
        if (!loaded) throw new SaveRejectedError("settings");
        return { data: loaded, updatedAt: row.updated_at };
      },
    });
    attempt.checkpoint();
    if (result.kind === "conflict") {
      const { snapshot, conflicts } = result;
      setPopupState(null);
      setRateDetail(null);
      setActivityPanel(null);
      setConflictDialog({
        latest: snapshot.data,
        updatedAt: snapshot.updatedAt,
        localPatches: patches,
        conflicts,
        choices: Object.fromEntries(
          conflicts.map((patch) => [pathKey(patch.path), "latest"]),
        ),
        submitted,
        discarded,
      });
      setSaved(`동시 수정 ${conflicts.length}건 확인 필요 · 작성 내용 유지`);
      return false;
    }
    if (result.kind !== "saved") {
      setRemoteNotice("race");
      setSaved(
        result.kind === "strict-race"
          ? "다른 저장이 먼저 반영됐습니다 · 복원하지 않음"
          : result.kind === "busy"
            ? "동시 저장이 이어지고 있습니다 · 작성 내용 유지 · 다시 저장해주세요"
            : "서버 저장을 확인하지 못했습니다 · 작성 내용 유지",
      );
      return false;
    }
    keepDrafts(result.snapshot.data);
    setBaseData(result.snapshot.data);
    setBaseUpdatedAt(result.snapshot.updatedAt);
    setRemoteNotice(null);
    setConflictDialog(null);
    setSaved(`${pageLabels[tab]} 저장 완료`);
    return true;
  };
  const saveProjectDraft = async (
    opened: Project,
    draft: Project,
    isNew: boolean,
    openedBase?: Project,
  ) => {
    if (!viewer || viewer.role === "viewer" || !dbLoaded) return false;
    const submitted = { base: baseData, draft: workspaceData.current };
    return runWorkspaceSave(async (attempt) => {
      const patches = projectSavePatches(
        submitted.base,
        submitted.draft,
        opened,
        draft,
        isNew,
      ).map((patch) => ({
        ...patch,
        before: valueAt(
          { projects: openedBase ? [openedBase] : [] },
          patch.path,
        ),
      }));
      attempt.checkpoint();
      if (!patches.length) {
        setPopupState(null);
        return true;
      }
      const latest = submitted.base,
        updatedAt = baseUpdatedAt || "local-preview";
      if (staleProjectEdits(latest, patches).length) {
        setRemoteNotice("project-conflict");
        setSaved("같은 과제를 다른 사용자가 수정했습니다 · 작성 내용 유지");
        return false;
      }
      const saved = await commitPatches(
        latest,
        updatedAt,
        patches,
        submitted,
        attempt,
      );
      if (saved) setPopupState(null);
      return saved;
    });
  };
  const saveCurrent = async () => {
    if (
      !viewer ||
      viewer.role === "viewer" ||
      !dbLoaded ||
      saveInFlight.current
    )
      return;
    const submitted = { base: baseData, draft: workspaceData.current };
    const patches = diffData(
      withoutHistory(submitted.base),
      withoutHistory(submitted.draft),
    );
    if (!patches.length) return;
    await runWorkspaceSave(async (attempt) => {
      return commitPatches(
        submitted.base,
        baseUpdatedAt || "local-preview",
        patches,
        submitted,
        attempt,
      );
    });
  };
  const restorePageVersion = async () => {
    if (
      !viewer ||
      viewer.role === "viewer" ||
      !dbLoaded ||
      !revisionScope ||
      !selectedVersion ||
      !versionPreview?.patches.length
    )
      return;
    if (dirty || hrDirty || saveInFlight.current) return;
    const submitted = { base: baseData, draft: workspaceData.current };
    const expectedVersion = baseUpdatedAt;
    const selected = selectedVersion.id;
    setRestoreMessage("");
    const restored = await runWorkspaceSave(async (attempt) => {
      let latest = baseData;
      let updatedAt = expectedVersion ?? "local-preview";
      if (viewer.userId !== "local-preview") {
        attempt.stage("latest");
        const { data: row, error } = await supabase
          .from("app_state")
          .select("payload, updated_at")
          .eq("id", 1)
          .abortSignal(attempt.signal)
          .maybeSingle();
        attempt.checkpoint();
        if (error || !row?.payload || !row.updated_at) {
          setRestoreMessage(
            "최신 저장값을 확인하지 못했습니다. 잠시 후 다시 시도하세요.",
          );
          return false;
        }
        if (row.updated_at !== expectedVersion) {
          setRestoreMessage(
            "다른 저장이 먼저 반영됐습니다. 최신 이력을 확인한 뒤 다시 선택하세요.",
          );
          attempt.stage("settings");
          const loaded = await loadStoredData(row, viewer.role, attempt.signal);
          attempt.checkpoint();
          if (loaded) {
            rawSetData(loaded);
            setBaseData(loaded);
            setBaseUpdatedAt(row.updated_at);
          }
          return false;
        }
        attempt.stage("settings");
        const loaded = await loadStoredData(row, viewer.role, attempt.signal);
        attempt.checkpoint();
        if (!loaded) return false;
        latest = loaded;
        updatedAt = row.updated_at;
      }
      const confirmed = previewPageVersion(
        latest,
        latest.history ?? [],
        revisionScope,
        selected,
      );
      if (!confirmed?.patches.length) return false;
      return commitPatches(
        latest,
        updatedAt,
        confirmed.patches,
        submitted,
        attempt,
        [],
        selected,
      );
    });
    if (restored) {
      closeRevisionHistory();
      setSaved(`${pageLabels[tab]} 복원 완료`);
    } else {
      setRestoreMessage(
        (message) =>
          message ||
          "복원하지 못했습니다. 최신 이력을 확인한 뒤 다시 시도하세요.",
      );
    }
  };
  const resolveConflicts = async () => {
    if (!conflictDialog || saveInFlight.current) return;
    const {
      latest,
      updatedAt,
      localPatches,
      conflicts,
      choices,
      submitted,
      discarded = [],
    } = conflictDialog;
    await runWorkspaceSave(async (attempt) => {
      attempt.stage("prepare");
      const conflictKeys = new Set(
        conflicts.map((patch) => pathKey(patch.path)),
      );
      const selected = localPatches.filter(
        (patch) =>
          !conflictKeys.has(pathKey(patch.path)) ||
          choices[pathKey(patch.path)] === "mine",
      );
      attempt.checkpoint();
      if (!selected.length) {
        rawSetData((current) =>
          retainUnsubmittedDrafts(
            latest,
            submitted.base,
            submitted.draft,
            current,
            [...localPatches, ...discarded],
          ),
        );
        setBaseData(latest);
        setBaseUpdatedAt(updatedAt);
        setConflictDialog(null);
        setRemoteNotice(null);
        setSaved("최신 저장값으로 갱신");
        return true;
      }
      return commitPatches(latest, updatedAt, selected, submitted, attempt, [
        ...discarded,
        ...localPatches.filter((p) => !selected.includes(p)),
      ]);
    });
  };
  const discardChanges = async () => {
    if (saveInFlight.current) return;
    workspaceChanges.current++;
    setConflictDialog(null);
    if (remoteNotice && viewer?.userId !== "local-preview") {
      const { data: row } = await supabase
        .from("app_state")
        .select("payload, updated_at")
        .eq("id", 1)
        .maybeSingle();
      if (row?.payload && row.updated_at) {
        const latest = await loadStoredData(row, viewer?.role || "");
        if (!latest) {
          setSaved("기존 보험 제외 설정 확인 실패 · 데이터 유지");
          return;
        }
        rawSetData(latest);
        setBaseData(latest);
        setBaseUpdatedAt(row.updated_at);
        setRemoteNotice(null);
        setSaved("수정 취소 · 다른 사용자의 최신 저장 반영");
        return;
      }
    }
    rawSetData(baseData);
    setRemoteNotice(null);
    setSaved("수정 취소 · 최신 불러온 상태");
  };
  return {
    runWorkspaceSave,
    commitPatches,
    saveProjectDraft,
    saveCurrent,
    restorePageVersion,
    resolveConflicts,
    discardChanges,
  };
}
