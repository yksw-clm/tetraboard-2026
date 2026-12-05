import { avatarFramesPath, type AvatarFrameTarget } from "@tetraboard/protocol";
import { expect } from "vitest";
import { db, env, webRequest } from "./paymentFixtures";
import { registered } from "./supporterOperationFixtures";

export const profileIdFor = async (accountId: string) =>
  (await db
    .prepare("SELECT publicProfileId FROM user WHERE id=?")
    .bind(accountId)
    .first<string>("publicProfileId"))!;

export async function supporter() {
  const account = await registered();
  const contract = `sub_${account.id}`;
  await addEntitlement(account.id, contract);
  return { ...account, contract };
}

export async function addEntitlement(accountId: string, contract: string) {
  await db
    .prepare(`INSERT INTO payment_subscriptions
    (subscription_id,account_id,match_state,status,member_until_ms,updated_at_ms)
    VALUES (?,?,'matched','active',?,0)`)
    .bind(contract, accountId, Date.now() + 60_000)
    .run();
}

export async function batchFrames(targets: AvatarFrameTarget[], settings = env as Env) {
  const result = await webRequest(
    `/api${avatarFramesPath}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(targets),
    },
    settings,
  ).response;
  expect(result.headers.get("Cache-Control")).toBe("no-store");
  return result;
}
