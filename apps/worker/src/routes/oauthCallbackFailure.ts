import { analyticsCookie } from "../usageEvents/browserId";
import { hasGuestSessionCookie } from "./guestSession";

const errorCodePattern = /^[a-z0-9_]{1,64}$/i;

function hasCookie(request: Request, ...names: string[]) {
  return (request.headers.get("Cookie") ?? "")
    .split(";")
    .some((part) => names.includes(part.trim().split("=", 1)[0] ?? ""));
}

// 戻り先のエラーコードと、照合に使う Cookie の有無だけを残します。値やメールは出しません。
export function logOAuthCallbackFailure(
  request: Request,
  response: Response,
  env: Env,
  provider: string,
) {
  const location = response.headers.get("Location");
  if (!location) return;
  const origin = new URL(env.APP_ORIGIN).origin;
  const target = new URL(location, origin);
  const error = target.searchParams.get("error");
  if (target.origin !== origin || error === null) return;
  console.warn("OAuth callback failed", {
    provider,
    error: errorCodePattern.test(error) ? error : "unknown",
    returnPath: target.pathname,
    cookies: {
      analytics: hasCookie(request, analyticsCookie),
      state: hasCookie(request, "tetraboard-2026.state", "__Secure-tetraboard-2026.state"),
      guest: hasGuestSessionCookie(request),
    },
  });
}
