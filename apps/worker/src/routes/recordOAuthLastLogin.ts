import type { AuthEnv, OAuthCallback } from "../adapters/account/auth";
import { issuedSessionSetCookie } from "../adapters/account/authCookies";
import { recordLastLogin } from "../adapters/account/lastLogin";

const successDestinations = new Set([
  "/account",
  "/account/setup",
  "/account?guestMerge=1",
  "/admin",
]);

export async function recordOAuthLastLogin(
  request: Request,
  response: Response,
  env: AuthEnv,
  issued: OAuthCallback["issuedSession"],
) {
  if (!issued || response.status !== 302) return;
  const callback = new URL(request.url);
  if (
    !callback.pathname.endsWith(`/auth/callback/${issued.provider}`) ||
    !callback.searchParams.get("state") ||
    callback.searchParams.has("error")
  )
    return;
  const location = response.headers.get("Location");
  if (!location) return;
  try {
    const origin = new URL(env.APP_ORIGIN).origin;
    const destination = new URL(location, origin);
    if (
      destination.origin !== origin ||
      !successDestinations.has(destination.pathname + destination.search + destination.hash) ||
      (destination.pathname === "/admin" && issued.provider !== "google")
    )
      return;

    // Better Auth が発行した Cookie が後処理を経ても同じ応答に残っていることを確認します。
    if (issuedSessionSetCookie(response.headers, issued.cookieName) === issued.cookie)
      await recordLastLogin(env, issued);
  } catch {
    console.error("Last login could not be recorded");
  }
}
