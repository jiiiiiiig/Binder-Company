import assert from "node:assert/strict";
import {googleOAuthOptions, oauthHashSession} from "../app/auth-flow.ts";

assert.deepEqual(googleOAuthOptions("https://binder.example.com"), {
  redirectTo: "https://binder.example.com",
  queryParams: {
    prompt: "select_account",
  },
});

assert.deepEqual(
  oauthHashSession("#access_token=test-access&expires_in=3600&refresh_token=test-refresh&token_type=bearer"),
  {
    access_token: "test-access",
    refresh_token: "test-refresh",
  },
);
assert.equal(oauthHashSession("#expires_in=3600"), null);

console.log("auth flow tests passed");
