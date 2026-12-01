import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { oauthDatabaseNow } from "../src/adapters/account/providerAuthorizationClock";
import { sealToken } from "../src/adapters/account/authTokens";
import { requestDeletion } from "../src/flows/accountPurge/requestDeletion";
import { processDeletions } from "../src/flows/accountPurge/processDeletions";
import { accountFixture } from "./accountFixtures";
import {
  authPost,
  beginLink,
  beginNormal,
  createOAuthProfile,
  expectLinkResult,
  issuedSession,
  listProviders,
  mockProviderHTTP,
  providerPath,
  readNextLink,
} from "./loginProviderFixtures";

const testEnv = env as typeof env & {
  OAUTH_CUTOVER_TEST_DB: D1Database;
  OAUTH_CUTOVER_MIGRATIONS: Parameters<typeof applyD1Migrations>[1];
};
const db = testEnv.OAUTH_CUTOVER_TEST_DB;
const bindings = { ...env, APP_DB: db };
const google = createOAuthProfile("google");
const discord = createOAuthProfile("discord");
const departing = createOAuthProfile("discord");
const googleId = crypto.randomUUID();
const discordId = crypto.randomUUID();
const departingId = crypto.randomUUID();
let ownerCookie: string;

beforeAll(async () => {
  const migrations = testEnv.OAUTH_CUTOVER_MIGRATIONS;
  await applyD1Migrations(db, migrations.slice(0, -1));
  for (const [id, profile] of [
    [googleId, google],
    [discordId, discord],
    [departingId, departing],
  ] as const) {
    const user = await accountFixture(true, id, db);
    await db
      .prepare(`INSERT INTO account(id,userId,providerId,accountId,accessToken,createdAt,updatedAt)
      VALUES (?,?,?,?,?,1,1)`)
      .bind(
        crypto.randomUUID(),
        id,
        profile.provider,
        profile.subject,
        await sealToken(bindings, profile.token),
      )
      .run();
    if (id === googleId) ownerCookie = user.cookie;
  }
  await applyD1Migrations(db, migrations.slice(-1));
});

afterEach(() => vi.restoreAllMocks());

async function openForTest() {
  const epoch = (await db
    .prepare(`UPDATE oauth_write_boundary
    SET phase='open',database_id=?,opened_at_ms=${oauthDatabaseNow}
    RETURNING opened_at_ms`)
    .bind(env.OAUTH_WRITE_DB_ID)
    .first<number>("opened_at_ms"))!;
  // 同ミリ秒の認可は本番でも拒否するため、試験用に開始できる時刻を確認します。
  while ((await db.prepare(`SELECT ${oauthDatabaseNow} AS now`).first<number>("now"))! <= epoch) {}
}

test("実0069の準備中も両社の既存ログイン・セッション・退会が動き、開放以前の登録だけを拒否する", async () => {
  const oauth = await mockProviderHTTP();
  expect(await db.prepare("SELECT phase FROM oauth_write_boundary").first("phase")).toBe(
    "preparing",
  );
  for (const profile of [google, discord]) {
    const normal = await beginNormal(profile.provider, undefined, bindings);
    expect(issuedSession(await oauth.callback(normal, profile, { bindings }))).not.toBe("");
  }
  expect((await listProviders(ownerCookie, bindings)).status).toBe(200);
  const stop = await authPost(
    `${providerPath}/link`,
    { provider: "discord" },
    ownerCookie,
    bindings,
  );
  expect(stop.status).toBe(503);

  const created = createOAuthProfile("google");
  const blocked = await beginNormal("google", undefined, bindings);
  expect(issuedSession(await oauth.callback(blocked, created, { bindings }))).toBe("");
  const late = await beginNormal("google", undefined, bindings);
  const lateAfterRegistration = await beginNormal("google", undefined, bindings);
  const receipt = crypto.randomUUID() + crypto.randomUUID();
  expect(await requestDeletion(bindings, departingId, receipt)).toBe(true);
  await processDeletions(bindings, departingId);
  expect(oauth.revoked.map(({ provider }) => provider)).toEqual(["discord"]);

  await openForTest();
  expect(issuedSession(await oauth.callback(late, created, { bindings }))).toBe("");
  const fresh = await beginNormal("google", undefined, bindings);
  expect(issuedSession(await oauth.callback(fresh, created, { bindings }))).not.toBe("");
  const delayed = await oauth.callback(lateAfterRegistration, created, { bindings });
  expect(issuedSession(delayed)).toBe("");
  expect(
    await db
      .prepare("SELECT oauth_write_started_at_ms FROM account WHERE accountId=?")
      .bind(created.subject)
      .first(),
  ).toEqual({ oauth_write_started_at_ms: null });
});

test("復元の前から飛行中の通常・追加callbackは復元後のDBで確定しない", async () => {
  await openForTest();
  const oauth = await mockProviderHTTP();
  const normalProfile = createOAuthProfile("google");
  const linked = createOAuthProfile("discord");
  const existing = await beginNormal("google", undefined, bindings);
  const normal = await beginNormal("google", undefined, bindings);
  const source = await beginLink("discord", ownerCookie, bindings);
  const target = readNextLink(await oauth.callback(source, google, { bindings }), source);
  const copied = {
    ...bindings,
    OAUTH_WRITE_DB_ID: "7b32f756-ba1c-4247-a544-e91cfe64b9d3" as const,
  };
  const copiedNew = await beginNormal("google", undefined, copied);
  expect(issuedSession(await oauth.callback(copiedNew, normalProfile, { bindings: copied }))).toBe(
    "",
  );

  await db.prepare("UPDATE oauth_write_boundary SET phase='restoring', opened_at_ms=NULL").run();
  expect(await requestDeletion(bindings, googleId, crypto.randomUUID())).toBe(false);
  await openForTest();
  expect(issuedSession(await oauth.callback(existing, google, { bindings }))).toBe("");
  expect(issuedSession(await oauth.callback(normal, normalProfile, { bindings }))).toBe("");
  expectLinkResult(await oauth.callback(target, linked, { bindings }), "restart");
  const fresh = await beginLink("discord", ownerCookie, bindings);
  const freshTarget = readNextLink(await oauth.callback(fresh, google, { bindings }), fresh);
  expectLinkResult(await oauth.callback(freshTarget, linked, { bindings }), "linked");
  expect(
    await db
      .prepare("SELECT userId,oauth_write_started_at_ms FROM account WHERE accountId=?")
      .bind(linked.subject)
      .first(),
  ).toEqual({ userId: googleId, oauth_write_started_at_ms: null });
});
