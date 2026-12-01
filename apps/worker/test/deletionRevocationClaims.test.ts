import { env } from "cloudflare:workers";
import { afterEach, expect, test, vi } from "vitest";
import { processFixtureDeletion } from "./privacyFixtures";
import {
  revocationClaimLifetimeMs,
  minimumRevocationClaimToSendMs,
} from "../src/adapters/privacy/revocationTiming";
import {
  confirmDeletion,
  deletionState,
  dualDeletionSetup,
  getQueuedRevocations,
  submitDeletion,
} from "./loginProviderDeletionFixtures";
import { beginNormal, credentialOwner, issuedSession } from "./loginProviderFixtures";

afterEach(() => vi.restoreAllMocks());

test("受付直後と後続のジョブが並行しても同じ資格を一度だけ送信し、確定まで再登録を止める", async () => {
  const { oauth, user, added, cookie } = await dualDeletionSetup("google");
  const sent = Promise.withResolvers<AbortSignal | undefined>();
  const respond = Promise.withResolvers<void>();
  oauth.beforeRevocations.set("discord", async (signal) => {
    sent.resolve(signal);
    await respond.promise;
  });

  const { receipt, cleanup } = await confirmDeletion(cookie);
  try {
    const signal = await Promise.race([
      sent.promise,
      cleanup.then(() => {
        throw new Error("最初の解除に到達しませんでした");
      }),
    ]);
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(signal?.aborted).toBe(false);
    await processFixtureDeletion(user.id);
    expect(oauth.revoked.map(({ provider }) => provider).sort()).toEqual(["discord", "google"]);
    expect(await getQueuedRevocations(user.id)).toEqual(["discord"]);
    expect(await deletionState(receipt)).toEqual({ status: "processing" });
    expect(issuedSession(await oauth.callback(await beginNormal(added.provider), added))).toBe("");
  } finally {
    respond.resolve();
    await cleanup;
  }
  expect(oauth.revoked.map(({ provider }) => provider).sort()).toEqual(["discord", "google"]);
  expect(await deletionState(receipt)).toEqual({ status: "complete" });
  expect(issuedSession(await oauth.callback(await beginNormal(added.provider), added))).not.toBe(
    "",
  );
});

function pauseDiscordWrite<T>(db: D1Database, prefix: string, method: "first" | "run") {
  const written = Promise.withResolvers<T>();
  const resume = Promise.withResolvers<void>();
  const paused = new Proxy(db, {
    get(target, property) {
      if (property === "prepare")
        return (sql: string) => {
          const statement = target.prepare(sql);
          if (!sql.startsWith(prefix)) return statement;
          return new Proxy(statement, {
            get(statement, key) {
              if (key === "bind")
                return (...values: unknown[]) => {
                  const bound = statement.bind(...values);
                  if (values[1] !== "discord") return bound;
                  return {
                    async [method]() {
                      const result = (await bound[method]()) as T;
                      if (result) {
                        written.resolve(result);
                        await resume.promise;
                      }
                      return result;
                    },
                  };
                };
              return Reflect.get(statement, key, statement);
            },
          });
        };
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return { db: paused, written: written.promise, resume: resume.resolve };
}

test.each([0, minimumRevocationClaimToSendMs - 1])(
  "占有後に止まった実行が残り %s msで復帰しても送信せず、失効後は別の実行者が処理できる",
  async (remaining) => {
    const { oauth, user, cookie } = await dualDeletionSetup("google");
    const paused = pauseDiscordWrite<{ expiresAtMs: number }>(
      env.APP_DB,
      "UPDATE deletion_revocations SET revocation_claim_id=?4,",
      "first",
    );
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 1_000);
    const { response, cleanup } = await submitDeletion(cookie, paused.db);
    expect(response.status).toBe(202);
    const { receipt } = await response.json<{ receipt: string }>();
    try {
      const { expiresAtMs: deadline } = await Promise.race([
        paused.written,
        cleanup.then(() => {
          throw new Error("解除の占有を取得できませんでした");
        }),
      ]);
      clock.mockReturnValue(deadline - remaining);
      if (!remaining) {
        await processFixtureDeletion(user.id);
        expect(await deletionState(receipt)).toEqual({ status: "complete" });
      }
      paused.resume();
      await cleanup;
      if (remaining) {
        expect(oauth.revoked.map(({ provider }) => provider)).toEqual(["google"]);
        expect(await deletionState(receipt)).toEqual({ status: "processing" });
        clock.mockReturnValue(deadline);
        await processFixtureDeletion(user.id);
      }
    } finally {
      paused.resume();
      await cleanup;
    }
    expect(oauth.revoked.map(({ provider }) => provider).sort()).toEqual(["discord", "google"]);
    expect(await getQueuedRevocations(user.id)).toEqual([]);
    expect(await deletionState(receipt)).toEqual({ status: "complete" });
  },
);

test("送信記録の直後に止まった実行が失効後に復帰しても外部送信を始めない", async () => {
  const { oauth, user, cookie } = await dualDeletionSetup("google");
  const paused = pauseDiscordWrite<D1Result>(
    env.APP_DB,
    "INSERT INTO deletion_revocation_attempts",
    "run",
  );
  const now = Date.now() + 1_000;
  const clock = vi.spyOn(Date, "now").mockReturnValue(now);
  const { response, cleanup } = await submitDeletion(cookie, paused.db);
  expect(response.status).toBe(202);
  const { receipt } = await response.json<{ receipt: string }>();
  try {
    const written = await Promise.race([
      paused.written,
      cleanup.then(() => {
        throw new Error("送信記録に到達しませんでした");
      }),
    ]);
    expect(written.meta.changes).toBe(1);
    expect(oauth.revoked).toEqual([]);
    clock.mockReturnValue(now + revocationClaimLifetimeMs + 1);
    await processFixtureDeletion(user.id);
    expect(oauth.revoked.map(({ provider }) => provider).sort()).toEqual(["discord", "google"]);
    expect(await getQueuedRevocations(user.id)).toEqual(["discord"]);
    expect(await deletionState(receipt)).toEqual({ status: "processing" });
  } finally {
    paused.resume();
    await cleanup;
  }
  expect(oauth.revoked.map(({ provider }) => provider).sort()).toEqual(["discord", "google"]);
  expect(await getQueuedRevocations(user.id)).toEqual([]);
  expect(await deletionState(receipt)).toEqual({ status: "complete" });
});

test.each([true, false])(
  "同一社の古い送信が先に確定する場合=%sでも、両送信が確定するまで再登録を保留する",
  async (oldFirst) => {
    const { oauth, user, added, cookie } = await dualDeletionSetup("google");
    const oldSent = Promise.withResolvers<void>();
    const oldResponse = Promise.withResolvers<void>();
    const nextSent = Promise.withResolvers<void>();
    const nextResponse = Promise.withResolvers<void>();
    let sends = 0;
    let oldRemoteRevoked = false;
    oauth.beforeRevocations.set("discord", async () => {
      if (++sends === 1) {
        oldSent.resolve();
        await oldResponse.promise;
        oldRemoteRevoked = true;
      } else {
        nextSent.resolve();
        await nextResponse.promise;
      }
    });

    const now = Date.now() + 1_000;
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    const { receipt, cleanup } = await confirmDeletion(cookie);
    let retry: Promise<void> | undefined;
    try {
      await Promise.race([
        oldSent.promise,
        cleanup.then(() => {
          throw new Error("最初の解除に到達しませんでした");
        }),
      ]);
      clock.mockReturnValue(now + revocationClaimLifetimeMs + 1);
      retry = processFixtureDeletion(user.id);
      await Promise.race([
        nextSent.promise,
        retry.then(() => {
          throw new Error("再試行の解除に到達しませんでした");
        }),
      ]);

      if (oldFirst) {
        oldResponse.resolve();
        await cleanup;
      } else {
        nextResponse.resolve();
        await retry;
      }
      expect(oldRemoteRevoked).toBe(oldFirst);
      expect(await getQueuedRevocations(user.id)).toEqual(["discord"]);
      expect(await deletionState(receipt)).toEqual({ status: "processing" });
      expect(
        (
          await env.APP_DB.prepare(
            "SELECT claim_id FROM deletion_revocation_attempts WHERE account_id=? AND provider='discord'",
          )
            .bind(user.id)
            .all()
        ).results,
      ).toHaveLength(1);
      expect(issuedSession(await oauth.callback(await beginNormal(added.provider), added))).toBe(
        "",
      );
      if (oldFirst) nextResponse.resolve();
      else oldResponse.resolve();
    } finally {
      oldResponse.resolve();
      nextResponse.resolve();
      await Promise.all([cleanup, retry]);
    }
    clock.mockRestore();
    expect(oldRemoteRevoked).toBe(true);
    expect(await deletionState(receipt)).toEqual({ status: "complete" });
    expect(await credentialOwner(added)).toBeNull();
    expect(issuedSession(await oauth.callback(await beginNormal(added.provider), added))).not.toBe(
      "",
    );
    expect(await credentialOwner(added)).not.toBe(user.id);
    await processFixtureDeletion(user.id);
    expect(sends).toBe(2);
  },
);
