import { env } from "cloudflare:workers";
import { expect, test } from "vitest";
import {
  authRequest,
  beginLink,
  expectLinkResult,
  oauthReturn,
  providerPath,
  registeredFixture,
  rowCount,
} from "./loginProviderFixtures";

async function requests(cookie: string, profileId?: string | null) {
  return [
    await authRequest(providerPath, {
      headers: {
        Cookie: cookie,
        ...(profileId === undefined ? {} : { "X-Account-Profile-Id": profileId ?? "none" }),
      },
    }),
    await authRequest(`${providerPath}/link`, {
      method: "POST",
      headers: { Cookie: cookie, Origin: env.APP_ORIGIN, "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "google", profileId }),
    }),
  ];
}

test("別ウィンドウが未失効の別本人のCookieに切り替えると一覧・開始を拒む", async () => {
  const screen = await registeredFixture("google");
  const current = await registeredFixture("discord");
  const session = await authRequest("/api/account/session", { headers: { Cookie: screen.cookie } });
  const { user } = await session.json<{ user: { profileId: string } }>();
  const incomplete = await registeredFixture("discord", false);
  const flows = await rowCount("login_provider_links");
  for (const cookie of [current.cookie, incomplete.cookie]) {
    for (const response of await requests(cookie, user.profileId)) {
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ message: "ログイン状態を確認してください。" });
      expect(response.headers.getSetCookie()).toEqual([]);
    }
  }
  expect(await rowCount("login_provider_links")).toBe(flows);
});

test("IDが欠落した完成済みの旧本人や旧形式の要求には一覧も認可開始も返さない", async () => {
  const ready = await registeredFixture("discord");
  const legacy = await registeredFixture("discord");
  await env.APP_DB.prepare("UPDATE user SET publicProfileId=NULL WHERE id=?").bind(legacy.id).run();
  const incomplete = await registeredFixture("discord", false);
  const flows = await rowCount("login_provider_links");
  for (const response of [
    ...(await requests(ready.cookie)),
    ...(await requests(legacy.cookie, null)),
  ])
    expect(response.status).toBe(401);
  for (const response of await requests(incomplete.cookie)) {
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ code: "profile_setup_required" });
  }
  for (const response of await requests(incomplete.cookie, null)) {
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ code: "profile_setup_required", profileId: null });
  }
  expect(await rowCount("login_provider_links")).toBe(flows);
});

test("本人と開始を照合できた復帰だけに、その操作の印を付ける", async () => {
  const user = await registeredFixture("google");
  const first = await beginLink("discord", user.cookie);
  const second = await beginLink("discord", user.cookie);
  expect(first.attemptId).not.toBe(second.attemptId);
  const untrusted = { error: "access_denied", linkAttempt: second.attemptId };
  expectLinkResult(await oauthReturn({ ...first, binding: "" }, untrusted), "restart", null);
  expectLinkResult(await oauthReturn(first, untrusted), "cancelled", first);
  expectLinkResult(await oauthReturn(first, untrusted), "restart", null);
  expectLinkResult(await oauthReturn(second, { error: "server_error" }), "unavailable", second);

  const expired = await beginLink("discord", user.cookie);
  await env.APP_DB.prepare("UPDATE login_provider_links SET expires_at_ms=0 WHERE id=?")
    .bind(expired.attemptId)
    .run();
  expectLinkResult(await oauthReturn(expired, untrusted), "restart", null);
});
