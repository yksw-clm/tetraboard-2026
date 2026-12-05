import { profileHeaderOperationId } from "@tetraboard/protocol/profile-header";
import { expect, test, vi } from "vitest";
import { maintainProfileHeaders } from "../src/adapters/payments/profileHeaderCleanup";
import { applyProfileHeaderOperation } from "../src/adapters/payments/profileHeaders";
import { supporter } from "./avatarFrameFixtures";
import { db, env, paymentFixtures } from "./paymentFixtures";
import { registered } from "./supporterOperationFixtures";

paymentFixtures();

async function session(account: Awaited<ReturnType<typeof registered>>) {
  const sessionId = await db
    .prepare("SELECT id FROM session WHERE token=?")
    .bind(account.token)
    .first<string>("id");
  return { accountId: account.id, sessionId: sessionId! };
}

function reservations(accountId: string) {
  return db
    .prepare("SELECT operation_id FROM profile_header_operations WHERE account_id=?")
    .bind(accountId)
    .all<{ operation_id: string }>();
}

test("資格なし・境界閉鎖では復号せず、不正な画像は予約を作成しない", async () => {
  const inactive = await session(await registered());
  const valid = await session(await supporter());
  const input = {
    action: "replace" as const,
    viewerRef: "fixture-viewer",
    version: null,
    operationId: profileHeaderOperationId(Date.now()),
  };
  const decode = vi.fn(async () => false);
  const bytes = new Uint8Array([1]);
  expect(await applyProfileHeaderOperation(env, inactive, input, bytes, decode)).toBe("forbidden");
  const closed = { ...env, OAUTH_WRITE_DB_ID: crypto.randomUUID() } as Env;
  expect(await applyProfileHeaderOperation(closed, valid, input, bytes, decode)).toBe("forbidden");
  expect(decode).not.toHaveBeenCalled();
  expect(await applyProfileHeaderOperation(env, valid, input, bytes, decode)).toBe("invalid_image");
  expect(decode).toHaveBeenCalledTimes(1);
  expect((await reservations(valid.accountId)).results).toEqual([]);
});

test("期限切れの予約を捨てても同じ操作を復活させず、期限内の予約を残す", async () => {
  const owner = await session(await supporter());
  const now = Date.now();
  const expiredAt = now - 20 * 60_000;
  const expired = profileHeaderOperationId(expiredAt);
  const active = profileHeaderOperationId(now);
  for (const [operationId, issuedAt] of [
    [expired, expiredAt],
    [active, now],
  ] as const) {
    await db
      .prepare(`INSERT INTO profile_header_operations
      (account_id, operation_id, viewer_ref, version, state, created_at_ms, expires_at_ms)
      VALUES (?,?,'fixture-viewer',?,'pending',?,?)`)
      .bind(owner.accountId, operationId, crypto.randomUUID(), issuedAt, issuedAt + 10 * 60_000)
      .run();
  }
  await maintainProfileHeaders(env);
  expect((await reservations(owner.accountId)).results).toEqual([{ operation_id: active }]);
  const replay = {
    action: "replace" as const,
    viewerRef: "fixture-viewer",
    version: null,
    operationId: expired,
  };
  const decode = vi.fn(async () => true);
  expect(await applyProfileHeaderOperation(env, owner, replay, new Uint8Array([1]), decode)).toBe(
    "conflict",
  );
  expect(decode).not.toHaveBeenCalled();
  expect((await reservations(owner.accountId)).results).toEqual([{ operation_id: active }]);
});
