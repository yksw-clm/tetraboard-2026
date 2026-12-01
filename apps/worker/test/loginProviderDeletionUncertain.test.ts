import { env } from "cloudflare:workers";
import { afterEach, expect, test, vi } from "vitest";
import { processFixtureDeletion } from "./privacyFixtures";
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

afterEach(() => vi.restoreAllMocks());

test.each(["response lost", "ledger write failed"] as const)(
  "外部解除が未確認でも個人データを消し、解除確認までは同じ資格の登録と追加を保留する (%s)",
  async (fault) => {
    const { oauth, user, added, cookie } = await dualDeletionSetup("google");
    const other = await registeredFixture("google");
    const avatar = `avatars/${crypto.randomUUID()}.webp`;
    await env.APP_DB.prepare("UPDATE user SET avatarKey=? WHERE id=?").bind(avatar, user.id).run();
    if (fault === "response lost") oauth.lostRevocationResponses.add(added.provider);
    else {
      await env.APP_DB.prepare(`CREATE TRIGGER tb264_revocation_ack_abort
        BEFORE DELETE ON deletion_revocations WHEN OLD.provider='discord'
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
    expect(
      await env.APP_DB.prepare("SELECT email FROM user WHERE id=?").bind(user.id).first(),
    ).toBeNull();
    expect(await credentialOwner(user.profile)).toBeNull();
    expect(await credentialOwner(added)).toBeNull();
    expect((await listProviders(cookie)).status).toBe(401);
    expect(
      await env.APP_DB.prepare("SELECT avatar_key FROM deleted_accounts WHERE id=?")
        .bind(user.id)
        .first(),
    ).toEqual({ avatar_key: null });
    const holds = await env.APP_DB.prepare(
      "SELECT provider,subject_hash FROM deletion_provider_holds WHERE account_id=? ORDER BY provider",
    )
      .bind(user.id)
      .all<{ provider: string; subject_hash: string }>();
    expect(holds.results.map(({ provider }) => provider)).toEqual(["discord", "google"]);
    expect(JSON.stringify(holds.results)).not.toContain(added.subject);

    oauth.invalidRevocations.add(added.provider);
    await processFixtureDeletion(user.id);
    expect(await deletionState(receipt)).toEqual({ status: "processing" });
    expect(await getQueuedRevocations(user.id)).toEqual([added.provider]);

    const counts = await Promise.all([rowCount("user"), rowCount("session")]);
    for (const profile of [added, user.profile])
      expect(
        issuedSession(await oauth.callback(await beginNormal(profile.provider), profile)),
      ).toBe("");
    expect(await Promise.all([rowCount("user"), rowCount("session")])).toEqual(counts);
    const link = await beginLink(added.provider, other.cookie);
    const target = readNextLink(await oauth.callback(link, other.profile), link);
    expectLinkResult(await oauth.callback(target, added), "unavailable");
    expect(await credentialOwner(added)).toBeNull();

    oauth.invalidRevocations.clear();
    await processFixtureDeletion(user.id);
    expect(await deletionState(receipt)).toEqual({ status: "complete" });
    const fresh = await oauth.callback(await beginNormal(added.provider), added);
    expect(issuedSession(fresh)).not.toBe("");
    expect(await credentialOwner(added)).not.toBe(user.id);
  },
);
