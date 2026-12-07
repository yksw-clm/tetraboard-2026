import type { LoginProvider } from "@tetraboard/context-account";
import { env } from "cloudflare:workers";
import { revocationClaimLifetimeMs } from "../src/adapters/privacy/revocationTiming";
import { afterEach, expect, test, vi } from "vitest";
import { sealToken, unsealToken } from "../src/adapters/account/authTokens";
import { processFixtureDeletion } from "./privacyFixtures";
import {
  authPost,
  beginLink,
  beginNormal,
  createOAuthProfile,
  credentialOwner,
  expectLinkResult,
  gateBatch,
  issuedSession,
  listProviders,
  mockProviderHTTP,
  oauthReturn,
  readNextLink,
  registeredFixture,
} from "./loginProviderFixtures";

import {
  authenticateDeletion,
  submitDeletion,
  confirmDeletion,
  deletionState,
  getQueuedRevocations,
  deletionConfirmation,
  beginDeletionProviderReauth,
  expectDeletionProviderReturn,
  dualDeletionSetup,
} from "./loginProviderDeletionFixtures";

afterEach(() => vi.restoreAllMocks());

test.each(["google", "discord"] as const)(
  "追加が先に確定した退会は元の %s で確認し、失敗した社だけ解除を再試行する",
  async (source) => {
    const target = source === "google" ? "discord" : "google";
    const oauth = await mockProviderHTTP();
    const user = await registeredFixture(source);
    const added = createOAuthProfile(target);
    const initial = await beginLink(target, user.cookie);
    const next = readNextLink(await oauth.callback(initial, user.profile), initial);
    expectLinkResult(await oauth.callback(next, added), "linked");

    const addedSession = issuedSession(await oauth.callback(await beginNormal(target), added));
    expect(addedSession).not.toBe("");
    const confirmed = await authenticateDeletion(oauth, user.profile, addedSession);
    expect(await deletionConfirmation(confirmed)).toEqual({ verified: true, seated: false });
    oauth.rateLimitedRevocations.add("discord");
    const { receipt, cleanup } = await confirmDeletion(confirmed);
    await cleanup;

    expect(await deletionState(receipt)).toEqual({ status: "processing" });
    expect((await listProviders(user.cookie)).status).toBe(401);
    expect((await listProviders(addedSession)).status).toBe(401);
    expect((await listProviders(confirmed)).status).toBe(401);
    expect(await getQueuedRevocations(user.id)).toEqual(["discord"]);
    const expectedToken = (provider: LoginProvider) =>
      provider === source ? user.profile.token : added.token;
    expect(oauth.revoked.map(({ provider }) => provider).sort()).toEqual(["discord", "google"]);
    for (const { provider, token } of oauth.revoked)
      expect(token).toContain(expectedToken(provider));

    oauth.rateLimitedRevocations.clear();
    // 受付後は元の有効期限を過ぎても、プロバイダーが解除に成功できるなら完了します。
    const now = Date.now() + 2 * 60 * 60_000;
    const time = vi.spyOn(Date, "now").mockReturnValue(now);
    await processFixtureDeletion(user.id);
    time.mockRestore();
    expect(await deletionState(receipt)).toEqual({ status: "complete" });
    expect(await getQueuedRevocations(user.id)).toEqual([]);
    expect(oauth.revoked.map(({ provider }) => provider).sort()).toEqual([
      "discord",
      "discord",
      "google",
    ]);
    expect(await credentialOwner(user.profile)).toBeNull();
    expect(await credentialOwner(added)).toBeNull();
    const registeredAgain = await oauth.callback(await beginNormal(target), added);
    expect(issuedSession(registeredAgain)).not.toBe("");
    expect(await credentialOwner(added)).not.toBe(user.id);
    expect(await credentialOwner(added)).toBeTruthy();
  },
);

test("退会受付が先行すると、同時に交換中の追加資格は D1 で拒否される", async () => {
  const oauth = await mockProviderHTTP();
  const user = await registeredFixture("discord");
  const confirmed = await authenticateDeletion(oauth, user.profile, user.cookie);
  const candidate = createOAuthProfile("google");
  const first = await beginLink("google", confirmed);
  const next = readNextLink(await oauth.callback(first, user.profile), first);
  const entered = Promise.withResolvers<void>();
  const proceed = Promise.withResolvers<void>();
  const pendingLink = oauth.callback(next, candidate, {
    wait: async () => {
      entered.resolve();
      await proceed.promise;
    },
  });
  try {
    await entered.promise;
    const deletion = await confirmDeletion(confirmed);
    await deletion.cleanup;
    expect(await deletionState(deletion.receipt)).toEqual({ status: "complete" });
  } finally {
    proceed.resolve();
  }
  expectLinkResult(await pendingLink, "restart");
  expect(await credentialOwner(candidate)).toBeNull();
  expect(
    await env.APP_DB.prepare("SELECT 1 FROM login_provider_links WHERE user_id=?")
      .bind(user.id)
      .first(),
  ).toBeNull();
  expect(oauth.revoked.map(({ provider }) => provider)).toEqual(["discord"]);
});

test("追加連携を停止しても旧形式の処理中退会ジョブの資格を再試行して消去する", async () => {
  const bindings = { ...env, LOGIN_PROVIDER_LINKING_ENABLED: "false" };
  const oauth = await mockProviderHTTP();
  const { id } = await registeredFixture("google");
  const token = `legacy-${crypto.randomUUID()}`;
  const sealed = await sealToken(env, token);
  await env.APP_DB.prepare(
    "INSERT INTO deleted_accounts(id,requested_at_ms,receipt_hash) VALUES(?,?,?)",
  )
    .bind(id, Date.now(), crypto.randomUUID())
    .run();
  await env.APP_DB.prepare(
    "UPDATE deleted_accounts SET provider='google',revocation_token=? WHERE id=?",
  )
    .bind(sealed, id)
    .run();
  oauth.failedRevocations.add("google");
  await processFixtureDeletion(id, bindings);
  const job = () =>
    env.APP_DB.prepare(
      "SELECT provider,revocation_token,completed_at_ms FROM deleted_accounts WHERE id=?",
    )
      .bind(id)
      .first();
  expect(await job()).toEqual({
    provider: "google",
    revocation_token: sealed,
    completed_at_ms: null,
  });
  oauth.failedRevocations.clear();
  oauth.invalidRevocations.add("google");
  vi.spyOn(Date, "now").mockReturnValue(Date.now() + revocationClaimLifetimeMs + 1);
  await processFixtureDeletion(id, bindings);
  expect(await job()).toEqual({
    provider: null,
    revocation_token: null,
    completed_at_ms: expect.any(Number),
  });
  expect(oauth.revoked).toEqual([
    { provider: "google", token },
    { provider: "google", token },
  ]);
});

test("受付の事前確認後に別のプロバイダーが追加されたらD1が受付を保留し、両社確認後に解除する", async () => {
  const oauth = await mockProviderHTTP();
  const user = await registeredFixture("google");
  const confirmed = await authenticateDeletion(oauth, user.profile, user.cookie);
  const added = createOAuthProfile("discord");
  const flow = await beginLink("discord", confirmed);
  const next = readNextLink(await oauth.callback(flow, user.profile), flow);
  const commit = gateBatch(env.APP_DB, "INSERT INTO deleted_accounts");
  const pendingDeletion = submitDeletion(confirmed, commit.database);
  try {
    await Promise.race([
      commit.entered,
      pendingDeletion.then(() => {
        throw new Error("退会受付が D1 batch に到達しませんでした");
      }),
    ]);
    expectLinkResult(await oauth.callback(next, added), "linked");
  } finally {
    commit.release();
  }
  const held = await pendingDeletion;
  expect(held.response.status).toBe(409);
  expect(await listProviders(confirmed).then((r) => r.json())).toMatchObject({
    providers: ["google", "discord"],
  });
  expect(oauth.revoked).toEqual([]);
  const deletion = await confirmDeletion(confirmed);
  await deletion.cleanup;
  expect(await deletionState(deletion.receipt)).toEqual({ status: "complete" });
  expect(oauth.revoked.map(({ provider }) => provider).sort()).toEqual(["discord", "google"]);
  expect(await credentialOwner(added)).toBeNull();
});

test.each([
  ["google", "expired"],
  ["discord", "missing"],
  ["google", "revoked"],
  ["discord", "unknown_expiry"],
] as const)(
  "追加側が %s 登録に対して %s のとき、同じ外部本人の再認可後だけ受け付ける",
  async (source, condition) => {
    const { oauth, user, added, cookie } = await dualDeletionSetup(source);
    const account = () =>
      env.APP_DB.prepare(
        "SELECT accessToken,accessTokenExpiresAt FROM account WHERE userId=? AND addedLoginProvider=1",
      ).bind(user.id);
    if (condition === "revoked") {
      const stored = (await account().first<string>("accessToken"))!;
      oauth.invalidAccessTokens.add(await unsealToken(env, stored));
    } else {
      const invalid =
        condition === "missing"
          ? "accessToken=NULL"
          : condition === "expired"
            ? "accessTokenExpiresAt=0"
            : "accessTokenExpiresAt=NULL";
      await env.APP_DB.prepare(
        `UPDATE account SET ${invalid} WHERE userId=? AND addedLoginProvider=1`,
      )
        .bind(user.id)
        .run();
    }

    expect(await deletionConfirmation(cookie)).toEqual({
      verified: true,
      seated: false,
      additionalProvider: added.provider,
    });
    const { response } = await submitDeletion(cookie);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      code: "additional_reauth_required",
      provider: added.provider,
    });
    const originalRow = await account().first();
    const retainedProfile = await env.APP_DB.prepare(
      "SELECT name,username,publicProfileId FROM user WHERE id=?",
    )
      .bind(user.id)
      .first();
    const retainedOwner = await registeredFixture(added.provider);

    const wrong = await beginDeletionProviderReauth(cookie, added.provider);
    expectDeletionProviderReturn(await oauth.callback(wrong, retainedOwner.profile), "restart");
    const cancelled = await beginDeletionProviderReauth(cookie, added.provider);
    expectDeletionProviderReturn(
      await oauthReturn(cancelled, {
        error: "access_denied",
        error_description: "provider private",
      }),
      "cancelled",
    );
    const failed = await beginDeletionProviderReauth(cookie, added.provider);
    expectDeletionProviderReturn(
      await oauth.callback(failed, added, {
        wait: async () => {
          throw new Error("provider private");
        },
      }),
      "unavailable",
    );
    const switched = await beginDeletionProviderReauth(cookie, added.provider);
    expectDeletionProviderReturn(
      await oauth.callback(
        {
          ...switched,
          session: cookie.replace(issuedSessionFromCookie(cookie), retainedOwner.cookie),
        },
        added,
      ),
      "restart",
    );

    expect(await account().first()).toEqual(originalRow);
    expect(await credentialOwner(added)).toBe(user.id);
    expect(await credentialOwner(retainedOwner.profile)).toBe(retainedOwner.id);
    expect(
      await env.APP_DB.prepare("SELECT name,username,publicProfileId FROM user WHERE id=?")
        .bind(user.id)
        .first(),
    ).toEqual(retainedProfile);
    expect(await listProviders(cookie).then((r) => r.json())).toMatchObject({
      providers: ["google", "discord"],
    });
    expect(oauth.revoked).toEqual([]);

    let consent = await beginDeletionProviderReauth(cookie, added.provider);
    if (condition === "unknown_expiry") {
      const stopped = consent;
      const otherBrowser = await oauth.callback(await beginNormal(added.provider), added);
      expect(issuedSession(otherBrowser)).not.toBe("");
      expect(await deletionConfirmation(cookie)).toEqual({
        verified: true,
        seated: false,
        additionalProvider: added.provider,
      });
      const held = (await submitDeletion(cookie)).response;
      expect(held.status).toBe(409);
      expect(await held.json()).toMatchObject({ code: "additional_reauth_required" });
      consent = await beginDeletionProviderReauth(cookie, added.provider);
      expectDeletionProviderReturn(await oauth.callback(stopped, added), "restart");
    }
    const fresh = { ...added, token: `fresh-${added.token}` };
    expectDeletionProviderReturn(await oauth.callback(consent, fresh));
    expectDeletionProviderReturn(await oauth.callback(consent, fresh), "restart");
    expect(await deletionConfirmation(cookie)).toEqual({ verified: true, seated: false });
    const { receipt, cleanup } = await confirmDeletion(cookie);
    await cleanup;
    expect(await deletionState(receipt)).toEqual({ status: "complete" });
    expect(oauth.revoked.find(({ provider }) => provider === added.provider)?.token).toContain(
      fresh.token,
    );
  },
);

function issuedSessionFromCookie(cookie: string) {
  return cookie.split("; ").find((item) => item.startsWith("tetraboard-2026.session_token="))!;
}

test("受付時に失効・セッション終了が起きた場合はD1で保留、自動解除を先に試し、外部のinvalid_tokenでは完了しない", async () => {
  const { oauth, user, added, cookie } = await dualDeletionSetup("google");
  const write = gateBatch(env.APP_DB, "INSERT INTO deleted_accounts");
  const pending = submitDeletion(cookie, write.database);
  const originalExpiry = await env.APP_DB.prepare(
    "SELECT accessTokenExpiresAt FROM account WHERE userId=? AND addedLoginProvider=1",
  )
    .bind(user.id)
    .first<string>("accessTokenExpiresAt");
  try {
    await Promise.race([
      write.entered,
      pending.then(() => {
        throw new Error("受付batchに到達しませんでした");
      }),
    ]);
    await env.APP_DB.prepare(
      "UPDATE account SET accessTokenExpiresAt=0 WHERE userId=? AND addedLoginProvider=1",
    )
      .bind(user.id)
      .run();
  } finally {
    write.release();
  }
  expect((await pending).response.status).toBe(409);
  expect(oauth.revoked).toEqual([]);
  await env.APP_DB.prepare(
    "UPDATE account SET accessTokenExpiresAt=? WHERE userId=? AND addedLoginProvider=1",
  )
    .bind(originalExpiry, user.id)
    .run();
  const sessionBatch = gateBatch(env.APP_DB, "INSERT INTO deleted_accounts");
  const pendingSession = submitDeletion(cookie, sessionBatch.database);
  try {
    await Promise.race([
      sessionBatch.entered,
      pendingSession.then(() => {
        throw new Error("受付batchに到達しませんでした");
      }),
    ]);
    expect((await authPost("/api/auth/sign-out", {}, cookie)).status).toBe(200);
  } finally {
    sessionBatch.release();
  }
  expect((await pendingSession).response.status).toBe(409);
  expect(oauth.revoked).toEqual([]);
  expect(await credentialOwner(added)).toBe(user.id);

  const provedAgain = await authenticateDeletion(oauth, user.profile, user.cookie);
  const avatar = crypto.randomUUID();
  await env.APP_DB.prepare(
    "INSERT INTO privacy_avatar_uploads(key,account_id,started_at_ms) VALUES(?,?,?)",
  )
    .bind(avatar, user.id, Date.now())
    .run();
  oauth.invalidRevocations.add(added.provider);
  const { receipt, cleanup } = await confirmDeletion(provedAgain);
  await cleanup;
  expect(await deletionState(receipt)).toEqual({ status: "processing" });
  expect((await listProviders(provedAgain)).status).toBe(401);
  expect(oauth.revoked.map(({ provider }) => provider).sort()).toEqual(["discord", "google"]);
  expect(await getQueuedRevocations(user.id)).toEqual([added.provider]);
  await env.APP_DB.prepare("DELETE FROM privacy_avatar_uploads WHERE key=?").bind(avatar).run();
  const time = vi.spyOn(Date, "now");
  time.mockReturnValue(Date.now() + revocationClaimLifetimeMs + 1);
  await processFixtureDeletion(user.id);
  expect(await deletionState(receipt)).toEqual({ status: "processing" });
  oauth.invalidRevocations.clear();
  time.mockReturnValue(Date.now() + revocationClaimLifetimeMs + 1);
  await processFixtureDeletion(user.id);
  expect(await deletionState(receipt)).toEqual({ status: "complete" });
});
