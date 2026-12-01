import { env } from "cloudflare:workers";
import {
  oauthDatabaseNow,
  providerAuthorizationLifetimeMs,
} from "../src/adapters/account/providerAuthorizationClock";
import { providerDeletionHash } from "../src/adapters/account/providerDeletionHold";
import { sealToken } from "../src/adapters/account/authTokens";
import { processFixtureDeletion } from "./privacyFixtures";
import { afterEach, expect, test, vi } from "vitest";
import {
  authenticateDeletion,
  confirmDeletion,
  dualDeletionSetup,
  submitDeletion,
} from "./loginProviderDeletionFixtures";
import {
  authPost,
  beginLink,
  createOAuthProfile,
  gateBatch,
  mockProviderHTTP,
  oauthReturn,
  rowCount,
  beginNormal,
  credentialOwner,
  expectLinkResult,
  issuedSession,
  readNextLink,
  registeredFixture,
} from "./loginProviderFixtures";

afterEach(() => vi.restoreAllMocks());

test.each(["google", "discord"] as const)(
  "退会解除の保留中に始めた %s 認可を、保留解除後の通常登録・追加に使えない",
  async (provider) => {
    const { oauth, user, added, cookie } = await dualDeletionSetup(provider);
    const other = await registeredFixture(added.provider);
    const sent = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    oauth.beforeRevocations.set(provider, async () => {
      sent.resolve();
      await release.promise;
    });
    const { cleanup } = await confirmDeletion(cookie);
    const flows = await (async () => {
      try {
        await Promise.race([
          sent.promise,
          cleanup.then(() => {
            throw new Error("解除未送信");
          }),
        ]);
        const normal = await beginNormal(provider);
        const staleAfterReregistration = await beginNormal(provider);
        const original = await beginLink(provider, other.cookie);
        const link = readNextLink(await oauth.callback(original, other.profile), original);
        return { normal, link, staleAfterReregistration };
      } finally {
        release.resolve();
        await cleanup;
      }
    })();
    const normal = await oauth.callback(flows.normal, user.profile);
    expect(issuedSession(normal)).toBe("");
    expectLinkResult(await oauth.callback(flows.link, user.profile), "restart");
    expect(await credentialOwner(user.profile)).toBeNull();

    expect(issuedSession(await oauth.callback(await beginNormal(provider), user.profile))).not.toBe(
      "",
    );
    const stale = await oauth.callback(flows.staleAfterReregistration, user.profile);
    expect(issuedSession(stale)).toBe("");
    expect(new URL(stale.headers.get("Location")!, env.APP_ORIGIN).pathname).toBe("/login");
  },
);

test.each([
  ["google", "normal"],
  ["discord", "normal"],
  ["google", "link"],
  ["discord", "link"],
] as const)(
  "%s の資格を照合済みでも、保存待ちの間に解除が確定した %s は拒否する",
  async (provider, path) => {
    const { oauth, user, added, cookie } = await dualDeletionSetup(provider);
    const other = await registeredFixture(added.provider);
    const sent = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    oauth.beforeRevocations.set(provider, async () => {
      sent.resolve();
      await release.promise;
    });
    const { cleanup } = await confirmDeletion(cookie);
    const write = gateBatch(env.APP_DB, "INSERT INTO account");
    let pending: Promise<Response> | undefined;
    try {
      await Promise.race([
        sent.promise,
        cleanup.then(() => {
          throw new Error("解除未送信");
        }),
      ]);
      const normal = await beginNormal(provider);
      const start = await beginLink(provider, other.cookie);
      const linked = readNextLink(await oauth.callback(start, other.profile), start);
      pending = oauth.callback(path === "normal" ? normal : linked, user.profile, {
        bindings: { ...env, APP_DB: write.database },
      });
      await Promise.race([
        write.entered,
        pending.then(() => {
          throw new Error("保存未到達");
        }),
      ]);
      release.resolve();
      await cleanup;
      write.release();
      const response = await pending;
      if (path === "normal") expect(issuedSession(response)).toBe("");
      else expectLinkResult(response, "restart");
      expect(await credentialOwner(user.profile)).toBeNull();
      if (path === "link") {
        const fresh = await beginLink(provider, other.cookie);
        const target = readNextLink(await oauth.callback(fresh, other.profile), fresh);
        expectLinkResult(await oauth.callback(target, user.profile), "linked");
        expect(await credentialOwner(user.profile)).toBe(other.id);
      }
    } finally {
      release.resolve();
      write.release();
      await Promise.all([cleanup, pending]);
    }
  },
);

test.each(["mismatch", "revoked", "unknown"] as const)(
  "Google のアクセストークン照合が %s のとき新規登録・連携を拒否し、既存ログインには照会を追加しない",
  async (fault) => {
    const oauth = await mockProviderHTTP();
    const other = await registeredFixture("discord");
    const existing = await registeredFixture("google");
    const profile = createOAuthProfile("google");
    const override =
      fault === "mismatch"
        ? { subject: existing.profile.subject }
        : {
            status: fault === "revoked" ? 401 : 503,
          };
    oauth.accessResponses.set(profile.token, override);
    oauth.accessResponses.set(existing.profile.token, override);
    const calls = vi.fn();
    oauth.beforeProviderChecks.set("google", calls);
    expect(issuedSession(await oauth.callback(await beginNormal("google"), profile))).toBe("");
    expect(await credentialOwner(profile)).toBeNull();
    const link = await beginLink("google", other.cookie);
    const target = readNextLink(await oauth.callback(link, other.profile), link);
    expectLinkResult(await oauth.callback(target, profile), "restart");
    expect(await credentialOwner(profile)).toBeNull();
    expect(calls).toHaveBeenCalledTimes(2);
    expect(
      issuedSession(await oauth.callback(await beginNormal("google"), existing.profile)),
    ).not.toBe("");
    expect(calls).toHaveBeenCalledTimes(2);
  },
);

test("Discordの本人情報APIが失効を返した新規資格は保存せず、正常時も各交換につき1回の照会で済む", async () => {
  const oauth = await mockProviderHTTP();
  const original = await registeredFixture("google");
  const profile = createOAuthProfile("discord");
  oauth.accessResponses.set(profile.token, { status: 401 });
  const check = vi.fn();
  oauth.beforeProviderChecks.set("discord", check);
  expect(issuedSession(await oauth.callback(await beginNormal("discord"), profile))).toBe("");
  const first = await beginLink("discord", original.cookie);
  const target = readNextLink(await oauth.callback(first, original.profile), first);
  expectLinkResult(await oauth.callback(target, profile), "unavailable");
  expect(await credentialOwner(profile)).toBeNull();
  expect(check).toHaveBeenCalledTimes(2);
  oauth.accessResponses.clear();
  expect(issuedSession(await oauth.callback(await beginNormal("discord"), profile))).not.toBe("");
  expect(check).toHaveBeenCalledTimes(3);
});

test("同じミリ秒は拒否し、プロバイダー又は主体が異なる同じ時刻の履歴は妨げない", async () => {
  const oauth = await mockProviderHTTP();
  const profile = createOAuthProfile("google");
  const normal = await beginNormal("google");
  const state = normal.url.searchParams.get("state");
  const start =
    (await env.APP_DB.prepare(`SELECT json_extract(value,'$.serverContext.startedAt') AS start
    FROM verification WHERE identifier=?`)
      .bind(state)
      .first<number>("start"))!;
  const hash = await providerDeletionHash(env, profile.provider, profile.subject);
  await env.APP_DB.prepare("INSERT INTO deletion_provider_releases VALUES (?,?,?)")
    .bind(profile.provider, hash, start)
    .run();
  expect(issuedSession(await oauth.callback(normal, profile))).toBe("");
  expect(await credentialOwner(profile)).toBeNull();

  const original = await registeredFixture("discord");
  const initial = await beginLink("google", original.cookie);
  const row = (await env.APP_DB.prepare(
    "SELECT started_at_ms FROM login_provider_links WHERE user_id=?",
  )
    .bind(original.id)
    .first<number>("started_at_ms"))!;
  await env.APP_DB.prepare(
    "UPDATE deletion_provider_releases SET released_at_ms=? WHERE subject_hash=?",
  )
    .bind(row, hash)
    .run();
  const sameTime = readNextLink(await oauth.callback(initial, original.profile), initial);
  expectLinkResult(await oauth.callback(sameTime, profile), "restart");
  const next = await beginLink("google", original.cookie);
  const differentStart = (await env.APP_DB.prepare(
    "SELECT started_at_ms FROM login_provider_links WHERE user_id=?",
  )
    .bind(original.id)
    .first<number>("started_at_ms"))!;
  await env.APP_DB.prepare(
    "UPDATE deletion_provider_releases SET released_at_ms=? WHERE subject_hash=?",
  )
    .bind(differentStart, hash)
    .run();
  const other = createOAuthProfile("google");
  const otherHash = await providerDeletionHash(env, other.provider, other.subject);
  await env.APP_DB.prepare("INSERT INTO deletion_provider_releases VALUES (?,?,?)")
    .bind("discord", otherHash, differentStart)
    .run();
  const target = readNextLink(await oauth.callback(next, original.profile), next);
  expectLinkResult(await oauth.callback(target, other), "linked");
  expect(await credentialOwner(other)).toBe(original.id);
});

test("期限後に履歴を物理回収しても過去の通常state、追加の旧行、消費済みstateは復活しない", async () => {
  const oauth = await mockProviderHTTP();
  const source = await registeredFixture("discord");
  const profile = createOAuthProfile("google");
  const normal = await beginNormal("google");
  const initial = await beginLink("google", source.cookie);
  const state = normal.url.searchParams.get("state")!;
  const limit = providerAuthorizationLifetimeMs;
  await env.APP_DB.batch([
    env.APP_DB.prepare(`UPDATE verification SET value=json_set(value,'$.serverContext.startedAt',
      ${oauthDatabaseNow}-${limit}) WHERE identifier=?`).bind(state),
    env.APP_DB.prepare("UPDATE login_provider_links SET started_at_ms=NULL WHERE user_id=?").bind(
      source.id,
    ),
  ]);
  expect(issuedSession(await oauth.callback(normal, profile))).toBe("");
  expect(
    await env.APP_DB.prepare("SELECT id FROM verification WHERE identifier=?").bind(state).first(),
  ).toBeNull();
  expect(issuedSession(await oauth.callback(normal, profile))).toBe("");
  expectLinkResult(await oauthReturn(initial, { code: "old" }), "restart");

  const hash = await providerDeletionHash(env, profile.provider, profile.subject);
  await env.APP_DB.prepare(
    `INSERT INTO deletion_provider_releases VALUES (?,?,${oauthDatabaseNow}-${limit})`,
  )
    .bind(profile.provider, hash)
    .run();
  expect(issuedSession(await oauth.callback(await beginNormal("google"), profile))).not.toBe("");
  expect(
    await env.APP_DB.prepare("SELECT 1 FROM deletion_provider_releases WHERE subject_hash=?")
      .bind(hash)
      .first(),
  ).toBeNull();
});

test.each(["legacy", "normalized"] as const)(
  "%s の識別可能な処理中ジョブは送信前に保留を復元する",
  async (format) => {
    const oauth = await mockProviderHTTP();
    const user = await registeredFixture("discord");
    const token = await sealToken(env, user.profile.token);
    await env.APP_DB.prepare(
      "INSERT INTO deleted_accounts(id,requested_at_ms,receipt_hash) VALUES (?,?,?)",
    )
      .bind(user.id, Date.now(), crypto.randomUUID())
      .run();
    if (format === "legacy")
      await env.APP_DB.prepare(
        "UPDATE deleted_accounts SET provider='discord',revocation_token=? WHERE id=?",
      )
        .bind(token, user.id)
        .run();
    else
      await env.APP_DB.prepare(
        "INSERT INTO deletion_revocations(account_id,provider,token) VALUES (?,'discord',?)",
      )
        .bind(user.id, token)
        .run();
    const hash = await providerDeletionHash(env, user.profile.provider, user.profile.subject);
    let normal: Awaited<ReturnType<typeof beginNormal>>;
    oauth.beforeRevocations.set("discord", async () => {
      expect(
        await env.APP_DB.prepare(
          "SELECT account_id FROM deletion_provider_holds WHERE subject_hash=?",
        )
          .bind(hash)
          .first("account_id"),
      ).toBe(user.id);
      normal = await beginNormal("discord");
    });
    await processFixtureDeletion(user.id);
    expect(oauth.revoked).toHaveLength(1);
    expect(issuedSession(await oauth.callback(normal!, user.profile))).toBe("");
    expect(await credentialOwner(user.profile)).toBeNull();
    expect(
      await env.APP_DB.prepare(
        "SELECT provider FROM deletion_provider_releases WHERE subject_hash=?",
      )
        .bind(hash)
        .first("provider"),
    ).toBe("discord");
  },
);

test("新規の単独登録ジョブは受付時に保留を保存し、ゲストの古い認可で登録・統合しない", async () => {
  const oauth = await mockProviderHTTP();
  const user = await registeredFixture("discord");
  const cookie = await authenticateDeletion(oauth, user.profile, user.cookie);
  const hash = await providerDeletionHash(env, user.profile.provider, user.profile.subject);
  const sent = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  oauth.beforeRevocations.set("discord", async () => {
    sent.resolve();
    await finish.promise;
  });
  const { response, cleanup } = await submitDeletion(cookie);
  expect(response.status).toBe(202);
  try {
    await Promise.race([
      sent.promise,
      cleanup.then(() => {
        throw new Error("解除未送信");
      }),
    ]);
    expect(
      await env.APP_DB.prepare(
        "SELECT account_id FROM deletion_provider_holds WHERE subject_hash=?",
      )
        .bind(hash)
        .first("account_id"),
    ).toBe(user.id);
    const guestResponse = await authPost("/api/account/guest", { name: "ゲスト本人" });
    expect(guestResponse.status).toBe(201);
    const guest = guestResponse.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
    const normal = await beginNormal("discord", undefined, env, guest);
    finish.resolve();
    await cleanup;
    const before = await rowCount("user");
    expect(issuedSession(await oauth.callback(normal, user.profile))).toBe("");
    expect(await rowCount("user")).toBe(before);
    expect(await credentialOwner(user.profile)).toBeNull();
  } finally {
    finish.resolve();
    await cleanup;
  }
});

test.each(["legacy", "normalized", "confirmed"] as const)(
  "主体不明の %s ジョブは配信後のWorkerでも外部送信や処理完了ができない",
  async (format) => {
    const oauth = await mockProviderHTTP();
    const id = crypto.randomUUID();
    const token = await sealToken(env, "old-credential");
    await env.APP_DB.prepare(
      "INSERT INTO deleted_accounts(id,requested_at_ms,receipt_hash) VALUES (?,?,?)",
    )
      .bind(id, Date.now(), id)
      .run();
    if (format === "legacy")
      await env.APP_DB.prepare(
        "UPDATE deleted_accounts SET provider='discord',revocation_token=? WHERE id=?",
      )
        .bind(token, id)
        .run();
    if (format !== "legacy")
      await env.APP_DB.prepare(`INSERT INTO deletion_revocations
      (account_id,provider,token,revocation_confirmed) VALUES (?,'discord',?,?)`)
        .bind(id, format === "confirmed" ? "" : token, Number(format === "confirmed"))
        .run();

    await processFixtureDeletion(id);
    expect(oauth.revoked).toEqual([]);
    expect(
      await env.APP_DB.prepare("SELECT completed_at_ms FROM deleted_accounts WHERE id=?")
        .bind(id)
        .first(),
    ).toEqual({ completed_at_ms: null });
    expect(
      await env.APP_DB.prepare(`SELECT 1 AS pending FROM deleted_accounts WHERE id=?1 AND revocation_token IS NOT NULL
      UNION SELECT 1 AS pending FROM deletion_revocations WHERE account_id=?1`)
        .bind(id)
        .first(),
    ).toEqual({ pending: 1 });
  },
);

test("準備中は開始時刻のない旧stateでも、期限切れ履歴は既存ログインを妨げない", async () => {
  const oauth = await mockProviderHTTP();
  const user = await registeredFixture("google");
  const hash = await providerDeletionHash(env, user.profile.provider, user.profile.subject);
  const startOldState = async () => {
    const flow = await beginNormal("google");
    await env.APP_DB.prepare(`UPDATE verification SET value=json_remove(value,'$.serverContext.startedAt')
      WHERE identifier=?`)
      .bind(flow.url.searchParams.get("state"))
      .run();
    return flow;
  };
  await env.APP_DB.prepare(
    "UPDATE oauth_write_boundary SET phase='preparing',opened_at_ms=NULL",
  ).run();
  try {
    await env.APP_DB.prepare(
      `INSERT INTO deletion_provider_releases VALUES ('google',?,${oauthDatabaseNow})`,
    )
      .bind(hash)
      .run();
    expect(issuedSession(await oauth.callback(await startOldState(), user.profile))).toBe("");
    await env.APP_DB.prepare(`UPDATE deletion_provider_releases
    SET released_at_ms=${oauthDatabaseNow}-${providerAuthorizationLifetimeMs} WHERE subject_hash=?`)
      .bind(hash)
      .run();

    expect(issuedSession(await oauth.callback(await startOldState(), user.profile))).not.toBe("");
    expect(
      await env.APP_DB.prepare(
        "SELECT 1 AS present FROM deletion_provider_releases WHERE subject_hash=?",
      )
        .bind(hash)
        .first(),
    ).toEqual({ present: 1 });
  } finally {
    await env.APP_DB.prepare("UPDATE oauth_write_boundary SET phase='open',opened_at_ms=0").run();
  }
});
