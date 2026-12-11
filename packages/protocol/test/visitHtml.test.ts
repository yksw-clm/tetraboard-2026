import { describe, expect, test } from "bun:test";
import {
  analyticsCookie,
  browserIdFromRequest,
  isVisitHtmlResponse,
  shouldIssueAnalyticsCookie,
  withAnalyticsCookie,
} from "../src/visitHtml";

const browser = "Mozilla/5.0 (Macintosh) Chrome/140";
const id = "84df4767-5267-4b04-ad2b-b573a4288fc1";
const get = (path: string, headers: Record<string, string> = {}) =>
  new Request(`https://tetraboard.net${path}`, { headers });
const html = (status = 200) =>
  new Response("<html><head></head></html>", {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });

describe("visitHtml", () => {
  test("正しい形の計測用 Cookie だけをブラウザ ID として読む", () => {
    expect(browserIdFromRequest(get("/", { Cookie: `a=1; ${analyticsCookie}=${id}` }))).toBe(id);
    expect(browserIdFromRequest(get("/", { Cookie: `${analyticsCookie}=not-uuid` }))).toBeNull();
  });

  test("正常な HTML の GET だけを目印の対象にする", () => {
    expect(isVisitHtmlResponse(get("/"), html(), "/")).toBe(true);
    expect(isVisitHtmlResponse(get("/"), new Response(null, { status: 304 }), "/")).toBe(true);
    expect(isVisitHtmlResponse(get("/"), html(404), "/")).toBe(false);
    expect(isVisitHtmlResponse(get("/terms"), html(), "/terms")).toBe(false);
    expect(isVisitHtmlResponse(get("/", { Upgrade: "websocket" }), html(), "/")).toBe(false);
    expect(
      isVisitHtmlResponse(
        get("/"),
        new Response("{}", { headers: { "Content-Type": "application/json" } }),
        "/",
      ),
    ).toBe(false);
  });

  test("Cookie を持たないブラウザにだけ発行する", () => {
    expect(shouldIssueAnalyticsCookie(get("/", { "User-Agent": browser }), "/")).toBe(true);
    expect(
      shouldIssueAnalyticsCookie(
        get("/", { "User-Agent": browser, Cookie: `${analyticsCookie}=${id}` }),
        "/",
      ),
    ).toBe(false);
    expect(shouldIssueAnalyticsCookie(get("/", { "User-Agent": "Googlebot" }), "/")).toBe(false);
    expect(shouldIssueAnalyticsCookie(get("/admin", { "User-Agent": browser }), "/admin")).toBe(
      false,
    );
  });

  test("Cookie を付け、共有のキャッシュに載せない", () => {
    const response = withAnalyticsCookie(
      new Response("x", { headers: { "Cache-Control": "public, max-age=60" } }),
      id,
      new URL("https://tetraboard.net/"),
    );
    expect(response.headers.get("Set-Cookie")).toBe(
      `${analyticsCookie}=${id}; Path=/; Max-Age=31536000; SameSite=Lax; Secure`,
    );
    expect(response.headers.get("Cache-Control")).toBe("private, max-age=60");
  });
});
