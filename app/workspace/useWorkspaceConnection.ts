"use client";
import type { Session } from "@supabase/supabase-js";
import { useEffect } from "react";
import { oauthHashSession } from "../auth-flow";
import { needsEmploymentDepartureMigration } from "../employment";
import {
connectionFailure,
connectionTimeoutMessage,
watchInitialConnection,
} from "../initial-connection";
import { needsParticipationRangeMigration } from "../participation";
import { supabase } from "../supabase";
import type { LiveWorkspaceContext } from "./context";
import { loadStoredData } from "./load";
import type { Data,Viewer } from "./model";
export function useWorkspaceConnection(
  context: Pick<
    LiveWorkspaceContext,
    | "initialData"
    | "rawSetData"
    | "setAuthError"
    | "setAuthReady"
    | "setBaseData"
    | "setBaseUpdatedAt"
    | "setConnectionRetryRequired"
    | "setDbLoaded"
    | "setDeniedEmail"
    | "setRemoteNotice"
    | "setSaved"
    | "setViewer"
  >,
) {
  const {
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
  } = context;
  useEffect(() => {
    let active = true;
    let loadedUserId: string | null = null;
    let authSubscription: {
      unsubscribe: () => void;
    } | null = null;
    const connection = watchInitialConnection((stage) => {
      if (!active) return;
      active = false;
      setViewer(null);
      setDbLoaded(false);
      setDeniedEmail("");
      setConnectionRetryRequired(true);
      setAuthError(connectionTimeoutMessage(stage));
      setAuthReady(true);
      setSaved("연결 확인 지연 · 저장 차단");
    });
    const load = async (session: Session | null) => {
      const user = session?.user;
      if (!active) return;
      if (!user) {
        setViewer(null);
        setDbLoaded(false);
        loadedUserId = null;
        setConnectionRetryRequired(false);
        setAuthError("");
        setDeniedEmail("");
        setAuthReady(true);
        setSaved("로그인 필요");
        return;
      }
      setAuthError("");
      const email = user.email || "";
      connection.stage("permission");
      const { data: access, error: accessError } = await supabase
        .from("authorized_users")
        .select("display_name, role, active")
        .eq("email", email.toLowerCase())
        .eq("active", true)
        .abortSignal(connection.signal)
        .maybeSingle();
      if (!active) return;
      if (accessError) {
        const failure = connectionFailure("permission", accessError);
        setViewer(null);
        setDeniedEmail("");
        setAuthError(failure.message);
        setConnectionRetryRequired(failure.retryConnection);
        setAuthReady(true);
        setSaved("로그인 권한 확인 실패");
        return;
      }
      if (!access) {
        setViewer(null);
        setDeniedEmail(email);
        setAuthReady(true);
        setSaved("접근 권한 없음");
        return;
      }
      setDeniedEmail("");
      setConnectionRetryRequired(false);
      setViewer({
        userId: user.id,
        displayName: String(
          access.display_name ||
            user.user_metadata?.full_name ||
            user.user_metadata?.name ||
            email,
        ),
        email,
        role: access.role as Viewer["role"],
      });
      connection.stage("data");
      const { data: row, error } = await supabase
        .from("app_state")
        .select("payload, updated_at")
        .eq("id", 1)
        .abortSignal(connection.signal)
        .maybeSingle();
      if (!active) return;
      if (error || !row?.payload || !row.updated_at) {
        const failure = connectionFailure("data", error);
        setViewer(null);
        setAuthError(failure.message);
        setConnectionRetryRequired(failure.retryConnection);
        setDbLoaded(false);
        setSaved(
          error?.code === "42501"
            ? "접근 권한 없음"
            : "불러오기 실패 · 저장 차단",
        );
      } else {
        const loaded = await loadStoredData(
            row,
            access.role,
            connection.signal,
          ),
          loadedUpdatedAt = row.updated_at;
        if (!active) return;
        if (!loaded) {
          setViewer(null);
          setDbLoaded(false);
          setAuthError(
            "기존 보험 제외 설정을 확인하지 못했습니다. 다시 연결해주세요.",
          );
          setConnectionRetryRequired(true);
          setAuthReady(true);
          setSaved("설정 확인 실패 · 저장 차단");
          return;
        }
        const employmentMigrationNeeded = needsEmploymentDepartureMigration(
            row.payload as Data,
          ),
          participationMigrationNeeded = needsParticipationRangeMigration(
            row.payload as Data,
          ),
          dataMigrationNeeded =
            employmentMigrationNeeded || participationMigrationNeeded;
        // Normalize in memory; persist only through an explicit user save.
        rawSetData(loaded);
        loadedUserId = user.id;
        setBaseData(loaded);
        setBaseUpdatedAt(loadedUpdatedAt);
        setDbLoaded(true);
        setRemoteNotice(null);
        setSaved(
          dataMigrationNeeded && access.role !== "viewer"
            ? "기존 데이터 보정 완료 · 수기 저장"
            : "최신 데이터 불러옴 · 수기 저장",
        );
      }
      setAuthReady(true);
    };
    const initializeAuth = async () => {
      try {
        const callbackParams = new URLSearchParams(
          window.location.hash.startsWith("#")
            ? window.location.hash.slice(1)
            : window.location.hash,
        );
        const callbackError =
          callbackParams.get("error_description") ||
          callbackParams.get("error");
        const hashSession = oauthHashSession(window.location.hash);
        const hasCallback = Boolean(window.location.hash);
        let session: Session | null = null;
        if (hasCallback)
          window.history.replaceState(
            null,
            "",
            `${window.location.pathname}${window.location.search}`,
          );
        if (callbackError) {
          if (!active) return;
          setAuthError(
            "Google 로그인을 완료하지 못했습니다. 다시 계정을 선택해주세요.",
          );
          setAuthReady(true);
          setSaved("Google 로그인 실패");
          return;
        }
        if (hashSession) {
          const { data, error } = await supabase.auth.setSession(hashSession);
          if (error) throw error;
          if (!data.session)
            throw new Error("로그인 세션이 생성되지 않았습니다.");
          session = data.session;
        } else {
          const { data, error } = await supabase.auth.getSession();
          if (error) throw error;
          session = data.session;
        }
        if (!active || !connection.isCurrent()) return;
        // Finance uses the existing OAuth callback without loading or migrating HR data.
        // This is a local navigation preference, never an authorization decision.
        let returnModule: string | null = null;
        try {
          const stored = sessionStorage.getItem("binder:return-module");
          if (stored === "finance" || stored === "settings") {
            returnModule = stored;
            sessionStorage.removeItem("binder:return-module");
          }
        } catch {
          /* Browser storage is optional. Never break HR login. */
        }
        if (session && returnModule) {
          window.location.replace(
            returnModule === "settings" ? "/settings" : "/finance",
          );
          return;
        }
        await load(session);
        if (!active) return;
        connection.complete();
        const { data: listener } = supabase.auth.onAuthStateChange(
          (_event, nextSession) => {
            // Supabase emits SIGNED_IN again on tab focus and TOKEN_REFRESHED regularly.
            // Same-user session maintenance must never replace an editor's in-memory draft.
            if (nextSession?.user?.id && nextSession.user.id === loadedUserId)
              return;
            window.setTimeout(() => {
              if (active) void load(nextSession);
            }, 0);
          },
        );
        authSubscription = listener.subscription;
      } catch (error) {
        if (!active) return;
        const failure = connectionFailure("session", error);
        setViewer(null);
        setDeniedEmail("");
        setAuthError(failure.message);
        setConnectionRetryRequired(failure.retryConnection);
        setAuthReady(true);
        setSaved("로그인 세션 저장 실패");
      } finally {
        connection.complete();
      }
    };
    void initializeAuth();
    return () => {
      active = false;
      connection.cancel();
      authSubscription?.unsubscribe();
    };
  }, [initialData,rawSetData,setAuthError,setAuthReady,setBaseData,setBaseUpdatedAt,setConnectionRetryRequired,setDbLoaded,setDeniedEmail,setRemoteNotice,setSaved,setViewer]);
}
