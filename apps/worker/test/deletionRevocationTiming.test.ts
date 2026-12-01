import { env } from "cloudflare:workers";
import { afterEach, expect, test, vi } from "vitest";
import { minimumRevocationLifetimeMs } from "../src/adapters/privacy/revocationTiming";
import {
  confirmDeletion,
  deletionConfirmation,
  dualDeletionSetup,
  submitDeletion,
} from "./loginProviderDeletionFixtures";

afterEach(() => vi.restoreAllMocks());

function expiresAt(userId: string, added: boolean, expires: number) {
  return env.APP_DB.prepare(
    "UPDATE account SET accessTokenExpiresAt=? WHERE userId=? AND addedLoginProvider=?",
  )
    .bind(expires, userId, Number(added))
    .run();
}

test("受付GETとPOSTで残り25秒未満を元登録・追加側のそれぞれの再認証へ戻し、境界値で受け付ける", async () => {
  expect(minimumRevocationLifetimeMs).toBe(25_000);
  const { user, added, cookie } = await dualDeletionSetup("google");
  const now = Date.now() + 1_000;
  vi.spyOn(Date, "now").mockReturnValue(now);
  const minimum = now + minimumRevocationLifetimeMs;

  await expiresAt(user.id, false, minimum - 1);
  expect(await deletionConfirmation(cookie)).toEqual({ verified: false, seated: false });
  expect((await submitDeletion(cookie)).response.status).toBe(403);

  await expiresAt(user.id, false, minimum);
  await expiresAt(user.id, true, minimum - 1);
  expect(await deletionConfirmation(cookie)).toEqual({
    verified: true,
    seated: false,
    additionalProvider: added.provider,
  });
  const refused = (await submitDeletion(cookie)).response;
  expect(refused.status).toBe(409);
  expect(await refused.json()).toMatchObject({ code: "additional_reauth_required" });

  await expiresAt(user.id, true, minimum);
  expect(await deletionConfirmation(cookie)).toEqual({ verified: true, seated: false });
  const { cleanup } = await confirmDeletion(cookie);
  await cleanup;
});

test("外部資格の照会中に余裕が減った場合は受け付けず、追加側の再認可へ戻す", async () => {
  const { oauth, user, added, cookie } = await dualDeletionSetup("google");
  const now = Date.now() + 1_000;
  const clock = vi.spyOn(Date, "now").mockReturnValue(now);
  await expiresAt(user.id, true, now + minimumRevocationLifetimeMs);
  const probe = vi.fn(() => clock.mockReturnValue(now + 1));
  oauth.beforeProviderChecks.set(added.provider, probe);

  const response = (await submitDeletion(cookie)).response;
  expect(probe).toHaveBeenCalledTimes(1);
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({
    code: "additional_reauth_required",
    provider: "discord",
  });
  expect(oauth.revoked).toEqual([]);
});

test("Workerの事前検査が先の時刻でもD1の受付時刻で残存期限を再検査する", async () => {
  const { oauth, user, cookie } = await dualDeletionSetup("discord");
  const actual = Date.now();
  vi.spyOn(Date, "now").mockReturnValue(actual - 5_000);
  await expiresAt(user.id, true, actual + minimumRevocationLifetimeMs - 1);
  expect(await deletionConfirmation(cookie)).toEqual({ verified: true, seated: false });

  const response = (await submitDeletion(cookie)).response;
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({
    message: "認証状態が変わりました。削除画面で再確認してください。",
  });
  expect(
    await env.APP_DB.prepare("SELECT id FROM deleted_accounts WHERE id=?").bind(user.id).first(),
  ).toBeNull();
  expect(oauth.revoked).toEqual([]);
});
