import { googleOAuthOptions } from "../auth-flow";
import { supabase } from "../supabase";
import type { LiveWorkspaceContext } from "./context";
export function createWorkspaceAuthActions(
  context: Pick<
    LiveWorkspaceContext,
    "setAuthError" | "setDeniedEmail" | "setViewer"
  >,
) {
  const { setAuthError, setDeniedEmail, setViewer } = context;
  const signIn = async () => {
    setAuthError("");
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: googleOAuthOptions(window.location.origin),
    });
    if (error) setAuthError(`Google 로그인 시작 실패: ${error.message}`);
  };
  const switchGoogleAccount = async () => {
    await supabase.auth.signOut({ scope: "local" });
    setViewer(null);
    setDeniedEmail("");
    setAuthError("");
    await signIn();
  };
  const signOut = async () => {
    await supabase.auth.signOut({ scope: "local" });
    setViewer(null);
  };
  return { signIn, switchGoogleAccount, signOut };
}
