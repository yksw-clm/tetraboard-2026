import type { LoginProvider } from "@tetraboard/context-account";
import { env } from "cloudflare:workers";
import { afterEach, expect, test, vi } from "vitest";
import { responseCookies } from "../src/adapters/account/authCookies";
import { sealToken } from "../src/adapters/account/authTokens";
import worker from "../src/worker";
import { fixtureDeletionBindings, processFixtureDeletion } from "./privacyFixtures";
import {
  authPost,
  beginLink,
  beginNormal,
  callbackCookie,
  createOAuthProfile,
  credentialOwner,
  expectLinkResult,
  gateBatch,
  issuedSession,
  listProviders,
  mockProviderHTTP,
  readNextLink,
  registeredFixture,
  type OAuthFlow,
  type OAuthProfile,
} from "./loginProviderFixtures";

afterEach(() => vi.restoreAllMocks());

async function authenticateDeletion(
  oauth: Awaited<ReturnType<typeof mockProviderHTTP>>,
  profile: OAuthProfile,
  cookie: string,
) {
  const response = await authPost("/api/account/deletion/reauth", {}, cookie);
  expect(response.status).toBe(200);
  const { url } = await response.json<{ url: string }>();
  const flow: OAuthFlow = {
    url: new URL(url),
    session: cookie,
    binding: response.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; "),
  };
  expect(new URL(flow.url.searchParams.get("redirect_uri")!).pathname).toBe(
    `/api/auth/callback/${profile.provider}`,
  );
  const result = await oauth.callback(flow, profile);
  expect(issuedSession(result)).not.toBe("");
  return responseCookies(
    new Request(env.APP_ORIGIN, { headers: { Cookie: callbackCookie(flow) } }),
    result,
  ).get("Cookie")!;
}

async function confirmDeletion(id: string, cookie: string, db = env.APP_DB) {
  const pending: Promise<unknown>[] = [];
  const response = await worker.fetch(
    new Request(`${env.APP_ORIGIN}/api/account/deletion/confirm`, {
      method: "POST",
      headers: { Cookie: cookie, Origin: env.APP_ORIGIN, "Content-Type": "application/json" },
      body: JSON.stringify({ confirm: true }),
    }),
    fixtureDeletionBindings(id, { ...env, APP_DB: db }),
    {
      waitUntil: (promise: Promise<unknown>) => {
        pending.push(promise);
      },
    } as unknown as ExecutionContext,
  );
  expect(response.status).toBe(202);
  const { receipt } = await response.json<{ receipt: string }>();
  return { receipt, cleanup: Promise.all(pending) };
}

async function deletionState(receipt: string) {
  const response = await authPost("/api/account/deletion/status", { receipt });
  expect(response.status).toBe(200);
  return response.json<{ status: "processing" | "complete" }>();
}

function getQueuedRevocations(id: string) {
  return env.APP_DB.prepare(
    "SELECT provider FROM deletion_revocations WHERE account_id=? ORDER BY provider",
  )
    .bind(id)
    .all<{ provider: LoginProvider }>()
    .then((result) => result.results.map(({ provider }) => provider));
}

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
    oauth.failedRevocations.add("discord");
    const { receipt, cleanup } = await confirmDeletion(user.id, confirmed);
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

    oauth.failedRevocations.clear();
    await processFixtureDeletion(user.id);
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
    const deletion = await confirmDeletion(user.id, confirmed);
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

test("旧形式の処理中退会ジョブの資格も解除・消去する", async () => {
  const oauth = await mockProviderHTTP();
  const id = crypto.randomUUID();
  const token = `legacy-${crypto.randomUUID()}`;
  const sealed = await sealToken(env, token);
  await env.APP_DB.prepare(`INSERT INTO deleted_accounts(id,requested_at_ms,receipt_hash,provider,revocation_token)
    VALUES(?,?,?,'google',?)`)
    .bind(id, Date.now(), crypto.randomUUID(), sealed)
    .run();
  oauth.failedRevocations.add("google");
  await processFixtureDeletion(id);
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
  await processFixtureDeletion(id);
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

test("同時進行中に連携が先に確定した場合も、退会受付batchの直前までに確定した資格を両社分処理する", async () => {
  const oauth = await mockProviderHTTP();
  const user = await registeredFixture("google");
  const confirmed = await authenticateDeletion(oauth, user.profile, user.cookie);
  const added = createOAuthProfile("discord");
  const flow = await beginLink("discord", confirmed);
  const next = readNextLink(await oauth.callback(flow, user.profile), flow);
  const commit = gateBatch(env.APP_DB, "INSERT INTO deleted_accounts");
  const pendingDeletion = confirmDeletion(user.id, confirmed, commit.database);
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
  const deletion = await pendingDeletion;
  await deletion.cleanup;
  expect(await deletionState(deletion.receipt)).toEqual({ status: "complete" });
  expect(oauth.revoked.map(({ provider }) => provider).sort()).toEqual(["discord", "google"]);
  expect(await credentialOwner(added)).toBeNull();
});
