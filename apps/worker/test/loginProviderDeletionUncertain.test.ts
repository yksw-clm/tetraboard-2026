import type { LoginProvider } from "@tetraboard/context-account";
import { env } from "cloudflare:workers";
import { afterEach, expect, test, vi } from "vitest";
import { revocationClaimLifetimeMs } from "../src/adapters/privacy/revocationTiming";
import {
  confirmDeletion,
  deletionState,
  dualDeletionSetup,
  getQueuedRevocations,
} from "./loginProviderDeletionFixtures";
import {
  beginLink,
  beginNormal,
  credentialOwner,
  expectLinkResult,
  issuedSession,
  listProviders,
  readNextLink,
  registeredFixture,
  rowCount,
} from "./loginProviderFixtures";
import { processFixtureDeletion } from "./privacyFixtures";

afterEach(() => vi.restoreAllMocks());

test.each([
  ["google", "response lost", "register"],
  ["discord", "response lost", "register"],
  ["google", "ledger write failed", "link"],
  ["discord", "ledger write failed", "link"],
] as const)(
  "成功した %s 側は %s の他方から独立して再利用できる (%s)",
  async (source, fault, reuse) => {
    const { oauth, user, added, cookie } = await dualDeletionSetup(source);
    const other = await registeredFixture(added.provider);
    const avatar = `avatars/${crypto.randomUUID()}.webp`;
    await env.APP_DB.batch([
      env.APP_DB.prepare("UPDATE user SET avatarKey=? WHERE id=?").bind(avatar, user.id),
      env.APP_DB.prepare("INSERT INTO privacy_avatar_uploads VALUES (?,?,?)").bind(
        avatar,
        user.id,
        Date.now(),
      ),
    ]);
    if (fault === "response lost") oauth.lostRevocationResponses.add(added.provider);
    else {
      await env.APP_DB.prepare(`CREATE TRIGGER tb264_revocation_ack_abort
        BEFORE DELETE ON deletion_revocations WHEN OLD.provider='${added.provider}'
        BEGIN SELECT RAISE(ABORT, 'acknowledgement lost'); END`).run();
    }

    const { receipt, cleanup } = await confirmDeletion(cookie);
    try {
      await cleanup;
    } finally {
      oauth.lostRevocationResponses.clear();
      await env.APP_DB.prepare("DROP TRIGGER IF EXISTS tb264_revocation_ack_abort").run();
    }
    expect(await deletionState(receipt)).toEqual({ status: "processing" });
    expect(await getQueuedRevocations(user.id)).toEqual([added.provider]);
    expect(await oldIdentity(user.id)).toEqual({
      email: expect.stringMatching(/^deleted-[a-f0-9]+@tetraboard\.invalid$/),
    });
    expect(await credentialOwner(user.profile)).toBeNull();
    expect(await credentialOwner(added)).toBeNull();
    expect((await listProviders(cookie)).status).toBe(401);
    await expectHolds(user.id, added.provider, added.subject);

    if (reuse === "register") {
      const profile = user.profile;
      expect(issuedSession(await oauth.callback(await beginNormal(source), profile))).not.toBe("");
      expect(await credentialOwner(profile)).toEqual(expect.any(String));
      expect(await credentialOwner(profile)).not.toBe(user.id);
    } else {
      const link = await beginLink(source, other.cookie);
      const target = readNextLink(await oauth.callback(link, other.profile), link);
      expectLinkResult(await oauth.callback(target, user.profile), "linked");
      expect(await credentialOwner(user.profile)).toBe(other.id);
    }

    const counts = await Promise.all([rowCount("user"), rowCount("session")]);
    expect(issuedSession(await oauth.callback(await beginNormal(added.provider), added))).toBe("");
    expect(await Promise.all([rowCount("user"), rowCount("session")])).toEqual(counts);
    const linkOwner = await registeredFixture(source);
    const link = await beginLink(added.provider, linkOwner.cookie);
    const target = readNextLink(await oauth.callback(link, linkOwner.profile), link);
    expectLinkResult(await oauth.callback(target, added), "unavailable");
    expect(await credentialOwner(added)).toBeNull();

    await env.APP_DB.prepare("DELETE FROM privacy_avatar_uploads WHERE account_id=?")
      .bind(user.id)
      .run();
    oauth.invalidRevocations.add(added.provider);
    const retryAt = Date.now() + revocationClaimLifetimeMs + 1;
    const time = vi.spyOn(Date, "now").mockReturnValue(retryAt);
    await processFixtureDeletion(user.id);
    expect(await oldIdentity(user.id)).toBeNull();
    expect(await deletionState(receipt)).toEqual({ status: "processing" });
    const ledger = () =>
      env.APP_DB.prepare(
        "SELECT revocation_confirmed,token FROM deletion_revocations WHERE account_id=?",
      )
        .bind(user.id)
        .first();
    expect(await ledger()).toEqual({ revocation_confirmed: 0, token: expect.any(String) });
    oauth.invalidRevocations.clear();
    time.mockReturnValue(retryAt + revocationClaimLifetimeMs + 1);
    await processFixtureDeletion(user.id);
    expect(await ledger()).toEqual({ revocation_confirmed: 1, token: "" });
    expect(await deletionState(receipt)).toEqual({ status: "processing" });
    await expectHolds(user.id, added.provider, added.subject);
    time.mockReturnValue(retryAt + 2 * revocationClaimLifetimeMs + 1);
    await processFixtureDeletion(user.id);
    time.mockRestore();
    expect(oauth.revoked.map(({ provider }) => provider).sort()).toEqual(
      [source, added.provider, added.provider, added.provider].sort(),
    );
    expect(issuedSession(await oauth.callback(await beginNormal(added.provider), added))).toBe("");
    expect(
      await env.APP_DB.prepare("SELECT avatar_key FROM deleted_accounts WHERE id=?")
        .bind(user.id)
        .first(),
    ).toEqual({ avatar_key: null });
  },
);

function oldIdentity(id: string) {
  return env.APP_DB.prepare("SELECT email FROM user WHERE id=?").bind(id).first();
}

async function expectHolds(id: string, provider: LoginProvider, subject: string) {
  const { results } = await env.APP_DB.prepare(
    "SELECT provider,subject_hash FROM deletion_provider_holds WHERE account_id=?",
  )
    .bind(id)
    .all<{ provider: string; subject_hash: string }>();
  expect(results.map((hold) => hold.provider)).toEqual([provider]);
  expect(JSON.stringify(results)).not.toContain(subject);
}
