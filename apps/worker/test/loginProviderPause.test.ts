import { env } from "cloudflare:workers";
import { afterEach, expect, test, vi } from "vitest";
import {
  authenticateDeletion,
  beginDeletionProviderReauth,
  deletionState,
  dualDeletionSetup,
  expectDeletionProviderReturn,
  getQueuedRevocations,
  submitDeletion,
} from "./loginProviderDeletionFixtures";
import {
  authPost,
  beginLink,
  beginNormal,
  createOAuthProfile,
  credentialOwner,
  expectLinkResult,
  issuedSession,
  listProviders,
  mockProviderHTTP,
  providerPath,
  readNextLink,
  registeredFixture,
  rowCount,
} from "./loginProviderFixtures";
import { accountSessionIdentity } from "../src/adapters/account/auth";
import { revocationClaimLifetimeMs } from "../src/adapters/privacy/revocationTiming";
import { processFixtureDeletion } from "./privacyFixtures";

const paused = () => ({ ...env, LOGIN_PROVIDER_LINKING_ENABLED: "false" });

afterEach(() => vi.restoreAllMocks());

test("停止中は追加の開始と開始済みの両段階を拒否し、正規ログインを続ける", async () => {
  const oauth = await mockProviderHTTP();
  const user = await registeredFixture("google");
  const target = createOAuthProfile("discord");
  const atOriginal = await beginLink("discord", user.cookie);
  const begin = await beginLink("discord", user.cookie);
  const atTarget = readNextLink(await oauth.callback(begin, user.profile), begin);

  const statesBefore = await rowCount("login_provider_links");
  const response = await authPost(
    `${providerPath}/link`,
    { provider: "discord" },
    user.cookie,
    paused(),
  );
  expect(response.status).toBe(503);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.json()).toEqual({ message: "ログイン方法を追加できません。" });
  expect(response.headers.getSetCookie()).toEqual([]);
  expect(await rowCount("login_provider_links")).toBe(statesBefore);
  expectLinkResult(
    await oauth.callback(atOriginal, user.profile, { bindings: paused() }),
    "unavailable",
  );
  expectLinkResult(await oauth.callback(atTarget, target, { bindings: paused() }), "unavailable");
  expect(await credentialOwner(target)).toBeNull();
  expect((await listProviders(user.cookie, paused())).status).toBe(200);

  const normal = await beginNormal("google", undefined, paused());
  expect(
    issuedSession(await oauth.callback(normal, user.profile, { bindings: paused() })),
  ).not.toBe("");

  const enabled = { ...env, LOGIN_PROVIDER_LINKING_ENABLED: "true" };
  const restarted = await beginLink("discord", user.cookie, enabled);
  const next = readNextLink(
    await oauth.callback(restarted, user.profile, { bindings: enabled }),
    restarted,
  );
  expectLinkResult(await oauth.callback(next, target, { bindings: enabled }), "linked");
  expect(await credentialOwner(target)).toBe(user.id);
});

test.each(["google", "discord"] as const)(
  "停止中も共有 callback で退会用の追加側を再認可し、両方を解除する (%s)",
  async (source) => {
    const { oauth, user, added, cookie } = await dualDeletionSetup(source);
    for (const profile of [user.profile, added]) {
      const normal = await beginNormal(profile.provider, undefined, paused());
      const session = issuedSession(await oauth.callback(normal, profile, { bindings: paused() }));
      expect(session).not.toBe("");
      const identity = await accountSessionIdentity(
        new Request(env.APP_ORIGIN, { headers: { Cookie: session } }),
        paused(),
      );
      expect(identity?.user.id).toBe(user.id);
    }
    await env.APP_DB.prepare(
      "UPDATE account SET accessTokenExpiresAt=0 WHERE userId=? AND providerId=?",
    )
      .bind(user.id, added.provider)
      .run();
    const reauthorize = await beginDeletionProviderReauth(cookie, added.provider, paused());
    expectDeletionProviderReturn(await oauth.callback(reauthorize, added, { bindings: paused() }));
    const { response, cleanup } = await submitDeletion(cookie, env.APP_DB, paused());
    expect(response.status).toBe(202);
    const { receipt } = await response.json<{ receipt: string }>();
    await cleanup;
    expect(await deletionState(receipt)).toEqual({ status: "complete" });
    expect(oauth.revoked.map(({ provider }) => provider).sort()).toEqual(["discord", "google"]);
  },
);

test("停止中も単独登録者の新形式退会ジョブを再試行して完了する", async () => {
  const oauth = await mockProviderHTTP();
  const user = await registeredFixture("google");
  const cookie = await authenticateDeletion(oauth, user.profile, user.cookie);
  oauth.failedRevocations.add("google");
  const { response, cleanup } = await submitDeletion(cookie, env.APP_DB, paused());
  expect(response.status).toBe(202);
  const { receipt } = await response.json<{ receipt: string }>();
  await cleanup;
  expect(await deletionState(receipt)).toEqual({ status: "processing" });
  expect(await getQueuedRevocations(user.id)).toEqual(["google"]);

  oauth.failedRevocations.clear();
  oauth.invalidRevocations.add("google");
  vi.spyOn(Date, "now").mockReturnValue(Date.now() + revocationClaimLifetimeMs + 1);
  await processFixtureDeletion(user.id, paused());
  expect(await getQueuedRevocations(user.id)).toEqual([]);
  expect(await deletionState(receipt)).toEqual({ status: "complete" });
  expect(oauth.revoked.map(({ provider }) => provider)).toEqual(["google", "google"]);
});
