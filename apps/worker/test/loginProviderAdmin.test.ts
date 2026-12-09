import { env } from "cloudflare:workers";
import { afterEach, expect, test, vi } from "vitest";
import {
  authPost,
  authRequest,
  beginLink,
  beginNormal,
  createOAuthProfile,
  expectLinkResult,
  issuedSession,
  mockProviderHTTP,
  ownSessionPath,
  readNextLink,
  registeredFixture,
} from "./loginProviderFixtures";

afterEach(() => vi.restoreAllMocks());

function localAdmin(id: string) {
  const served: string[] = [];
  const bindings = {
    ...env,
    ADMIN_ACCOUNT_IDS: JSON.stringify([id]),
    ASSETS: {
      fetch: async (request: Request) => {
        served.push(new URL(request.url).pathname);
        return new Response("Admin content");
      },
    } as Fetcher,
  };
  const get = (path: string, cookie: string) =>
    authRequest(path, { headers: { Cookie: cookie } }, bindings);
  return { served, bindings, get };
}

test("許可 ID でも Google で発行したセッションだけが管理画面・アセット・API を利用できる", async () => {
  const oauth = await mockProviderHTTP();
  const admin = await registeredFixture("discord");
  const panel = localAdmin(admin.id);
  const discordLogin = issuedSession(
    await oauth.callback(await beginNormal("discord"), admin.profile),
  );
  expect(discordLogin).not.toBe("");
  const google = createOAuthProfile("google");
  const source = await beginLink("google", discordLogin, panel.bindings);
  expect(source.url.href).toMatch(/^https:\/\/discord\.com\/api\/oauth2\/authorize\?/);
  const next = readNextLink(
    await oauth.callback(source, admin.profile, { bindings: panel.bindings }),
    source,
  );
  expect(next.url.href).toMatch(/^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?/);
  expectLinkResult(
    await oauth.callback(next, google, { bindings: panel.bindings }),
    "linked",
    next,
  );

  for (const cookie of [admin.cookie, discordLogin]) {
    const page = await panel.get("/admin/kpi", cookie);
    expect(page.status).toBe(302);
    expect(page.headers.get("Location")).toBe(
      `${env.APP_ORIGIN}/login?destination=admin&reauth=google`,
    );
    expect((await panel.get("/admin/assets/example.js", cookie)).status).toBe(403);
    const session = await panel.get("/api/admin/session", cookie);
    expect(session.status).toBe(403);
    expect(session.headers.get("Cache-Control")).toBe("no-store");
    expect(await session.json()).toEqual({
      code: "google_reauth_required",
      message: "管理画面にはGoogleでログインしてください。",
    });
    const deniedMutation = await authPost(
      "/api/admin/lobby-chat",
      { action: "accepting", accepting: false },
      cookie,
      panel.bindings,
    );
    expect(deniedMutation.status).toBe(403);
    expect(await deniedMutation.json()).toMatchObject({ code: "google_reauth_required" });
    expect(await (await panel.get(ownSessionPath, cookie)).json()).toMatchObject({
      user: { username: admin.username },
    });
  }
  expect(panel.served).toEqual([]);

  const googleLogin = await oauth.callback(await beginNormal("google", "admin"), google);
  expect(new URL(googleLogin.headers.get("Location")!, env.APP_ORIGIN).pathname).toBe("/admin");
  const googleCookie = issuedSession(googleLogin);
  expect(googleCookie).not.toBe("");
  for (const path of ["/admin/kpi", "/admin/assets/example.js", "/api/admin/session"]) {
    const allowed = await panel.get(path, googleCookie);
    expect(allowed.status).toBe(200);
    expect(allowed.headers.get("Cache-Control")).toBe("no-store");
  }
  expect(panel.served).toEqual(["/admin/index.html", "/admin/assets/example.js"]);

  const other = await registeredFixture("google");
  const otherCookie = issuedSession(
    await oauth.callback(await beginNormal("google"), other.profile),
  );
  for (const path of ["/admin", "/admin/assets/example.js", "/api/admin/session"])
    expect((await panel.get(path, otherCookie)).status).toBe(403);
  expect(await (await panel.get("/api/admin/session", otherCookie)).json()).toEqual({
    message: "管理画面を利用する権限がありません。",
  });
});

test("管理者が Discord を追加するときは Discord の認可から始める", async () => {
  const oauth = await mockProviderHTTP();
  const admin = await registeredFixture("google");
  const { bindings } = localAdmin(admin.id);
  const flow = await beginLink("discord", admin.cookie, bindings);
  expect(flow.url.href).toMatch(/^https:\/\/discord\.com\/api\/oauth2\/authorize\?/);
  expectLinkResult(
    await oauth.callback(flow, createOAuthProfile("discord"), { bindings }),
    "linked",
    flow,
  );
});

test("ログイン方法の記録が D1 で失敗すると一般セッションとしてだけ使える", async () => {
  const oauth = await mockProviderHTTP();
  const admin = await registeredFixture("google");
  const panel = localAdmin(admin.id);
  await env.APP_DB.prepare(`CREATE TRIGGER tb264_admin_abort BEFORE UPDATE OF loginProvider ON session
    BEGIN SELECT RAISE(ABORT, 'failed to store login provider'); END`).run();
  try {
    const signed = await oauth.callback(await beginNormal("google"), admin.profile);
    const cookie = issuedSession(signed);
    expect(cookie).not.toBe("");
    expect((await panel.get("/api/admin/session", cookie)).status).toBe(403);
    expect((await panel.get("/admin/assets/example.js", cookie)).status).toBe(403);
    expect(await (await panel.get(ownSessionPath, cookie)).json()).toMatchObject({
      user: { username: admin.username },
    });
  } finally {
    await env.APP_DB.prepare("DROP TRIGGER tb264_admin_abort").run();
  }
});
