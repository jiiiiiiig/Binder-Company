export function googleOAuthOptions(origin: string) {
  return {
    redirectTo: origin,
    queryParams: {
      prompt: "select_account",
    },
  };
}

export function oauthHashSession(hash: string) {
  const params = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);
  const accessToken = params.get("access_token");
  const refreshToken = params.get("refresh_token");

  if (!accessToken || !refreshToken) return null;

  return {
    access_token: accessToken,
    refresh_token: refreshToken,
  };
}
