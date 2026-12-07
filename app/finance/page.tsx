"use client";
import BrandMark from "../ui/BrandMark";
import DemoLogin, {isDemoLoginEnvironment} from "../DemoLogin";
import { useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../supabase";
import { googleOAuthOptions, oauthHashSession } from "../auth-flow";
import {connectionFailure,connectionTimeoutMessage,watchInitialConnection} from '../initial-connection';
import FinanceWorkspace from "./FinanceWorkspace";
import { getFinanceAccess } from "./store";
import "./finance.css";
type Viewer = {
    userId: string;
    email: string;
    name: string;
    role: "owner" | "editor" | "viewer";
    hrAllowed: boolean;
    local: boolean;
};
export default function FinancePage() {
 const demoAuth=isDemoLoginEnvironment();
    const [viewer, setViewer] = useState<Viewer | null>(null), [ready, setReady] = useState(false), [error, setError] = useState(""), [email, setEmail] = useState("");
    const [connectionRetryRequired,setConnectionRetryRequired]=useState(false);
    const identity = useRef<string | null>(null), authGeneration = useRef(0);
    useEffect(() => {
        let live = true, unsubscribe: (() => void) | undefined;
        const connection=watchInitialConnection(stage=>{
            if(!live)return;live=false;authGeneration.current++;
            setViewer(null);setConnectionRetryRequired(true);setError(connectionTimeoutMessage(stage));setReady(true);
        });
        const load = async (session: Session | null) => {
            if (!live)
                return;
            const request = ++authGeneration.current;
            // A token refresh must not unmount an editor with unsaved work.
            if (identity.current !== (session?.user.id ?? null))
                setViewer(null);
            identity.current = session?.user.id ?? null;
            setEmail(session?.user.email || "");
            if (!session) {
                setConnectionRetryRequired(false);
                setReady(true);
                return;
            }
            try {
                connection.stage('permission');
                const role = await getFinanceAccess(connection.signal);
                if (!live || request !== authGeneration.current || identity.current !== session.user.id)
                    return;
                if (!role) {
                    setConnectionRetryRequired(false);
                    setViewer(null);
                    setError("매출·매입관리 접근 권한이 없습니다. 관리자에게 이 업무의 권한을 요청하세요.");
                    setReady(true);
                    return;
                }
                const { data: hr,error:hrError } = await supabase.from("authorized_users").select("active").eq("email", (session.user.email || "").toLowerCase()).eq("active", true).abortSignal(connection.signal).maybeSingle();
                if(hrError)throw hrError;
                if (live && request === authGeneration.current && identity.current === session.user.id) {
                    setViewer({ userId: session.user.id, email: session.user.email || "", name: session.user.user_metadata?.full_name || session.user.user_metadata?.name || session.user.email || "사용자", role, hrAllowed: !!hr, local: false });
                    setError("");
                    setConnectionRetryRequired(false);
                    setReady(true);
                }
            }
            catch (cause) {
                if (live && request === authGeneration.current) {
                    if (["42501", "28000", "401", "PGRST301"].includes(String((cause as {
                        code?: string;
                    }).code)))
                        setViewer(null);
                    const failure=connectionFailure('permission',cause);
                    setError(failure.message);setConnectionRetryRequired(failure.retryConnection);
                    setReady(true);
                }
            }
        };
        const init = async () => {
            try {
                const params = new URLSearchParams(location.hash.replace(/^#/, "")), callbackError = params.get("error_description") || params.get("error");
                const tokens = oauthHashSession(location.hash);
                if (location.hash)
                    history.replaceState(null, "", location.pathname + location.search);
                if (callbackError)
                    throw new Error('Google 로그인을 완료하지 못했습니다.');
                const result = tokens ? await supabase.auth.setSession(tokens) : await supabase.auth.getSession();
                if(!live||!connection.isCurrent())return;
                if (result.error)
                    throw result.error;
                await load(result.data.session);
                if (!live)
                    return;
                connection.complete();
                const { data } = supabase.auth.onAuthStateChange((_event, session) => { setTimeout(() => { if (live)
                    void load(session); }, 0); });
                unsubscribe = () => data.subscription.unsubscribe();
            }
            catch (cause) {
                if (live) {
                    const failure=connectionFailure('session',cause);
                    setError(failure.message);setConnectionRetryRequired(failure.retryConnection);
                    setReady(true);
                }
            } finally {
                connection.complete();
            }
        };
        void init();
        return () => { live = false; connection.cancel();authGeneration.current++; unsubscribe?.(); };
    }, []);
    const signIn = async () => {
        setError("");
        if (email) {
            await supabase.auth.signOut({ scope: "local" });
            setViewer(null);
            setEmail("");
        }
        try {
            sessionStorage.setItem("binder:return-module", "finance");
        }
        catch { /* Optional local navigation preference. */ }
        const { error } = await supabase.auth.signInWithOAuth({ provider: "google", options: googleOAuthOptions(location.origin) });
        if (error)
            setError(`로그인 시작 실패: ${error.message}`);
    };
    if (viewer)
        return <FinanceWorkspace key={viewer.userId} viewer={viewer} onAccessRevoked={() => { authGeneration.current++; setViewer(null); setError("매출·매입 접근 권한을 다시 확인해야 합니다. 관리자에게 문의하거나 다시 로그인하세요."); }} onSignOut={async () => { authGeneration.current++; identity.current = null; await supabase.auth.signOut({ scope: "local" }); setViewer(null); setEmail(""); setError(""); }}/>;
    return <main className="auth-page"><section className="auth-card"><div className="brand-lockup auth-brand"><BrandMark className="brand-symbol"/><h1 className="brand-title"><span>매출·매입관리</span><strong>BINDER <em>바인더</em></strong></h1></div><p>{connectionRetryRequired?'연결을 완료하지 못했습니다.':ready ? (demoAuth?'데모 계정으로 로그인하세요.':"허용된 Google 계정으로 로그인하세요.") : "안전한 연결을 확인하고 있습니다."}</p>{email && <p>{email}</p>}{error && <div className="auth-error" role="alert">{error}</div>}{connectionRetryRequired?<button type="button" className="google-login" onClick={()=>location.reload()}>연결 다시 확인</button>:<>{ready && !demoAuth &&<button type="button" className="google-login" onClick={() => void signIn()}><b>G</b>{email ? "다른 Google 계정 선택" : "Google 계정 선택하여 로그인"}</button>}{ready&&<DemoLogin/>}</>}<a className="finance-auth-back" href="/">HR·과제관리로 이동</a></section></main>;
}
