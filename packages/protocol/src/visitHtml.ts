import { findPublicLegalPage } from "./legalPages";

// 画面の HTML を返す Worker（サーバーの Worker と、SvelteKit の画面の Worker）が共有する、
// 計測用 Cookie の発行と訪問の目印の判定です（ADR 0014、docs/specs/analytics.md）。

export const analyticsCookie = "tetraboard-2026.analytics";
const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function browserIdFromRequest(request: Request): string | null {
  const cookie = request.headers
    .get("Cookie")
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${analyticsCookie}=`))
    ?.slice(analyticsCookie.length + 1);
  return cookie && uuidV4.test(cookie) ? cookie : null;
}

export function isBrowserUserAgent(userAgent: string | null): boolean {
  return !!userAgent?.includes("Mozilla/") && !/bot|crawler|spider|headless/i.test(userAgent);
}

export function isExcludedVisitPath(path: string): boolean {
  return (
    Boolean(findPublicLegalPage(path)) ||
    path === "/admin" ||
    path === "/api" ||
    path.startsWith("/admin/") ||
    path.startsWith("/api/")
  );
}

/** HTML の応答に訪問の目印と計測用 Cookie を付ける対象かを返します。 */
export function isVisitHtmlResponse(request: Request, response: Response, path: string): boolean {
  if (request.method !== "GET" || request.headers.has("Upgrade") || isExcludedVisitPath(path))
    return false;
  if (response.status === 304) return true;
  return (
    response.ok &&
    response.headers.get("Content-Type")?.split(";")[0]?.trim().toLowerCase() === "text/html"
  );
}

/** 計測用 Cookie をまだ持たないブラウザに発行するかを返します。 */
export function shouldIssueAnalyticsCookie(request: Request, path: string): boolean {
  return (
    !path.startsWith("/admin") &&
    !path.startsWith("/api") &&
    isBrowserUserAgent(request.headers.get("User-Agent")) &&
    !browserIdFromRequest(request)
  );
}

export function withAnalyticsCookie(response: Response, browserId: string, url: URL): Response {
  const headers = new Headers(response.headers);
  headers.append(
    "Set-Cookie",
    `${analyticsCookie}=${browserId}; Path=/; Max-Age=31536000; SameSite=Lax${url.protocol === "https:" ? "; Secure" : ""}`,
  );
  // publicだけを除き、no-storeや再検証など既存の制約を保ちます。
  const directives = (headers.get("Cache-Control") ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter((value) => value && !/^public$/i.test(value));
  if (!directives.some((value) => /^private$/i.test(value))) directives.unshift("private");
  headers.set("Cache-Control", directives.join(", "));
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
