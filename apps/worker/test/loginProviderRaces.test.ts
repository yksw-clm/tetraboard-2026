import { env } from "cloudflare:workers";
import { afterEach, expect, test, vi } from "vitest";
import {
  authPost,
  beginLegacyLink,
  beginLink,
  beginNormal,
  createOAuthProfile,
  credentialOwner,
  expectLinkResult,
  gateBatch,
  issuedSession,
  linkPost,
  listProviders,
  mockProviderHTTP,
  oauthReturn,
  readNextLink,
  registeredFixture,
  rowCount,
} from "./loginProviderFixtures";

afterEach(() => vi.restoreAllMocks());

function synchronize(count: number) {
  let arrived = 0;
  const ready = Promise.withResolvers<void>();
  return async () => {
    if (++arrived === count) ready.resolve();
    await ready.promise;
  };
}

test.each(["owners", "different subjects", "same subject"] as const)(
  "D1 で追加連携同士が競合する場合に資格を1行だけ確定する (%s)",
  async (kind) => {
    const oauth = await mockProviderHTTP();
    const first = await registeredFixture("google");
    const second = kind === "owners" ? await registeredFixture("google") : first;
    const primary = createOAuthProfile("discord");
    const competing = kind === "different subjects" ? createOAuthProfile("discord") : primary;
    const a = await beginLink("discord", first.cookie);
    const b = await beginLink("discord", second.cookie);
    const wait = synchronize(2);
    const [resultA, resultB] = await Promise.all([
      oauth.callback(a, primary, { wait }),
      oauth.callback(b, competing, { wait }),
    ]);
    const winner =
      new URL(resultA.headers.get("Location")!, env.APP_ORIGIN).searchParams.get("linkResult") ===
      "linked"
        ? "first"
        : "second";
    const conflict = kind === "owners" ? "in_use" : "already_linked";
    expectLinkResult(resultA, winner === "first" ? "linked" : conflict);
    expectLinkResult(resultB, winner === "second" ? "linked" : conflict);
    if (kind === "owners") {
      expect(await credentialOwner(primary)).toBe(winner === "first" ? first.id : second.id);
    } else {
      expect(await credentialOwner(winner === "first" ? primary : competing)).toBe(first.id);
      const rows = await env.APP_DB.prepare(
        "SELECT accountId FROM account WHERE userId=? AND providerId='discord'",
      )
        .bind(first.id)
        .all();
      expect(rows.results).toHaveLength(1);
    }
    expect(
      await env.APP_DB.prepare("SELECT 1 FROM login_provider_links WHERE user_id IN (?,?)")
        .bind(first.id, second.id)
        .first(),
    ).toBeNull();
  },
);

test.each([true, false])(
  "通常登録と追加を同時に進め、D1で所有者を1人に確定する（追加先行 %s）",
  async (linkFirst) => {
    const oauth = await mockProviderHTTP();
    const account = await registeredFixture("google");
    const target = createOAuthProfile("discord");
    const flow = await beginLink("discord", account.cookie);
    const normal = await beginNormal("discord");
    const baseline = {
      user: await rowCount("user"),
      session: await rowCount("session"),
      account: await rowCount("account"),
    };
    const commit = gateBatch(env.APP_DB, "INSERT INTO user");
    const pendingRegistration = oauth.callback(normal, target, {
      bindings: { ...env, APP_DB: commit.database },
    });
    try {
      await Promise.race([
        commit.entered,
        pendingRegistration.then(() => {
          throw new Error("通常登録が D1 batch に到達しませんでした");
        }),
      ]);
      if (!linkFirst) commit.release();
      if (!linkFirst) await pendingRegistration;
      const linked = await oauth.callback(flow, target);
      expectLinkResult(linked, linkFirst ? "linked" : "in_use");
    } finally {
      commit.release();
    }

    const signedUp = await pendingRegistration;
    const row = await env.APP_DB.prepare("SELECT id FROM user WHERE email=?")
      .bind(target.email)
      .first<string>("id");
    const owner = await credentialOwner(target);
    if (linkFirst) {
      expect(row).toBeNull();
      expect(owner).toBe(account.id);
      expect(issuedSession(signedUp)).toBe("");
      expect(
        new URL(signedUp.headers.get("Location")!, env.APP_ORIGIN).searchParams.get("error"),
      ).toBe("unable_to_create_user");
      expect(await rowCount("user")).toBe(baseline.user);
      expect(await rowCount("session")).toBe(baseline.session);
    } else {
      expect(row).toBeTruthy();
      expect(owner).toBe(row);
      expect(issuedSession(signedUp)).not.toBe("");
      expect(await rowCount("user")).toBe(baseline.user! + 1);
      expect(await rowCount("session")).toBe(baseline.session! + 1);
    }
    expect(await rowCount("account")).toBe(baseline.account! + 1);
  },
);

test("成功応答の喪失と D1 書き込み障害を区別し、本人が一覧で復旧できる", async () => {
  const oauth = await mockProviderHTTP();
  const user = await registeredFixture("google");
  const target = createOAuthProfile("discord");
  const flow = await beginLink("discord", user.cookie);
  await env.APP_DB.prepare(`CREATE TRIGGER tb264_link_abort BEFORE DELETE ON login_provider_links
    WHEN OLD.stage='finishing' BEGIN SELECT RAISE(ABORT, 'private failure'); END`).run();
  try {
    expectLinkResult(await oauth.callback(flow, target), "unavailable");
    expect(await credentialOwner(target)).toBeNull();
    expect(await (await listProviders(user.cookie)).json()).toMatchObject({
      providers: ["google"],
    });
    expectLinkResult(await oauth.callback(flow, target), "restart");
  } finally {
    await env.APP_DB.prepare("DROP TRIGGER tb264_link_abort").run();
  }
  const retry = await beginLink("discord", user.cookie);
  await oauth.callback(retry, target);
  expect(await (await listProviders(user.cookie)).json()).toMatchObject({
    providers: ["google", "discord"],
  });
  expect(await (await linkPost({ provider: "discord" }, user.cookie)).json()).toEqual({
    status: "already_linked",
  });
  expectLinkResult(await oauth.callback(retry, target), "restart");
});

test("外部認証中にログアウトしたセッションの遅延応答は書き込まない", async () => {
  const oauth = await mockProviderHTTP();
  const user = await registeredFixture("google");
  const target = createOAuthProfile("discord");
  const flow = await beginLink("discord", user.cookie);
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const callback = oauth.callback(flow, target, {
    wait: async () => {
      entered.resolve();
      await release.promise;
    },
  });
  try {
    await entered.promise;
    expect((await authPost("/api/auth/sign-out", {}, user.cookie)).status).toBe(200);
  } finally {
    release.resolve();
  }
  expectLinkResult(await callback, "restart");
  expect(await credentialOwner(target)).toBeNull();
});

function failLinkCleanup(db: D1Database) {
  return new Proxy(db, {
    get(target, key) {
      if (key === "prepare")
        return (sql: string) => {
          if (sql === "DELETE FROM login_provider_links WHERE id=? AND stage=?")
            throw new Error("Cleanup temporarily unavailable");
          return target.prepare(sql);
        };
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

test.each(["source", "target"] as const)(
  "後処理用のD1操作が失敗しても、次のプロバイダーへの遷移と連携確定を保持する (%s)",
  async (stage) => {
    const oauth = await mockProviderHTTP();
    const user = await registeredFixture("google");
    const target = createOAuthProfile("discord");
    const fault = { bindings: { ...env, APP_DB: failLinkCleanup(env.APP_DB) } };
    let flow;
    if (stage === "source") {
      const source = await beginLegacyLink(user, "discord");
      const proved = await oauth.callback(source, user.profile, fault);
      expect(proved.headers.get("Location")).toMatch(/^https:\/\/discord\.com\//);
      flow = readNextLink(proved, source);
    } else {
      flow = await beginLink("discord", user.cookie);
    }

    const linked = await oauth.callback(flow, target, stage === "target" ? fault : undefined);
    expectLinkResult(linked, "linked");
    expect(await credentialOwner(target)).toBe(user.id);
    expectLinkResult(await oauth.callback(flow, target), "restart");
  },
);

test("後処理が失敗しても取消の結果を保持し、使い終わったstateは再利用できない", async () => {
  const oauth = await mockProviderHTTP();
  const user = await registeredFixture("discord");
  const flow = await beginLink("google", user.cookie);
  const response = await oauthReturn(
    flow,
    { error: "access_denied" },
    { ...env, APP_DB: failLinkCleanup(env.APP_DB) },
  );

  expectLinkResult(response, "cancelled");
  expectLinkResult(await oauth.callback(flow, user.profile), "restart");
  expect(await (await listProviders(user.cookie)).json()).toMatchObject({ providers: ["discord"] });
});
