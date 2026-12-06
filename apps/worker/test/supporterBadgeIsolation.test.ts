import { applyD1Migrations, createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env as bindings } from "cloudflare:workers";
import { expect, test, vi } from "vitest";
import { supporterBadgeConsentVersion, supporterBadgeVisibilitySchema } from "@tetraboard/protocol";
import { createPaymentCorrelator } from "../src/adapters/payments/correlator";
import worker from "../src/worker";
import { accountFixture } from "./accountFixtures";
import { profileIdFor } from "./avatarFrameFixtures";
import {
  completeEvent,
  env,
  installStripe,
  invoice,
  line,
  list,
  paymentFixtures,
  priceId,
  signedRequest,
  stripeAccountId,
  stripeHttp,
  subscription,
  subscriptionEvent,
  supporterPath,
  webhookPath,
  webRequest,
} from "./paymentFixtures";
import { post, registered } from "./supporterOperationFixtures";

paymentFixtures();

const { SUPPORTER_BADGE_LIVE_TEST_DB: liveDb, TEST_MIGRATIONS } = bindings as typeof bindings & {
  SUPPORTER_BADGE_LIVE_TEST_DB: D1Database;
  TEST_MIGRATIONS: Parameters<typeof applyD1Migrations>[1];
};
const liveEnv: Env = {
  ...env,
  APP_DB: liveDb,
  APP_ORIGIN: "https://tetraboard.net",
  STRIPE_SECRET_KEY: "sk_live_badge_fixture",
  STRIPE_WEBHOOK_SECRET: "whsec_badge_live_fixture",
};
const id = "sub_shared_badge";
const settingsPath = `${supporterPath}/badge-visibility`;

function liveRequest(path: string, init?: RequestInit) {
  const ctx = createExecutionContext();
  const response = worker.fetch(new Request(liveEnv.APP_ORIGIN + path, init), liveEnv, ctx);
  return { response, settled: () => waitOnExecutionContext(ctx) };
}

async function liveWebhook(
  event: ReturnType<typeof subscriptionEvent>,
  secret: string,
  status: number,
) {
  const { body, signature } = await signedRequest(event, { secret });
  const request = liveRequest(webhookPath, {
    method: "POST",
    body,
    headers: { "Stripe-Signature": signature },
  });
  expect((await request.response).status).toBe(status);
  await request.settled();
}

test("同じ擬似契約と公開IDを持つ独立DBで test/live の証跡・公開選択を共有しない", async () => {
  const now = Date.parse("2032-01-31T10:20:30+09:00");
  vi.spyOn(Date, "now").mockReturnValue(now);
  const seconds = now / 1000;
  const testOwner = await registered();
  const profileId = await profileIdFor(testOwner.id);
  const badge = `/api/players/${profileId}/supporter-badge`;
  const firstInvoice = {
    ...invoice("in_shared_badge", [line(id, seconds, seconds + 2_592_000)]),
    billing_reason: "subscription_create",
  };
  const makeContract = (ref: string, livemode: boolean) => ({
    ...subscription(id, ref),
    created: seconds,
    livemode,
  });
  installStripe({ [id]: makeContract(testOwner.ref, false) }, { [id]: [firstInvoice] });
  await completeEvent(subscriptionEvent("evt_shared", id));
  const testSetting = supporterBadgeVisibilitySchema.parse(
    await (await webRequest(settingsPath, { headers: testOwner.headers }).response).json(),
  );
  const { viewerRef, intervalId, revision } = testSetting;
  expect(
    (
      await post(testOwner, "badge-visibility", {
        viewerRef,
        intervalId,
        revision,
        enabled: true,
        consentVersion: supporterBadgeConsentVersion,
      })
    ).status,
  ).toBe(204);

  await applyD1Migrations(liveDb, TEST_MIGRATIONS);
  const liveOwner = await accountFixture(true, undefined, liveDb);
  await liveDb.batch([
    liveDb.prepare("INSERT INTO payment_stripe_accounts VALUES (1,?,1,1)").bind(stripeAccountId),
    liveDb
      .prepare(
        "UPDATE oauth_write_boundary SET phase='open',opened_at_ms=0,database_id=? WHERE id=1",
      )
      .bind(liveEnv.OAUTH_WRITE_DB_ID),
    liveDb.prepare("UPDATE user SET publicProfileId=? WHERE id=?").bind(profileId, liveOwner.id),
    liveDb
      .prepare(`INSERT INTO account (id,accountId,providerId,userId,createdAt,updatedAt)
      VALUES (?,?,'google',?,0,0)`)
      .bind(liveOwner.id, liveOwner.id, liveOwner.id),
  ]);
  const liveRef = await createPaymentCorrelator(liveEnv.PAYMENT_CORRELATION_SECRET!)(liveOwner.id);
  const contract = makeContract(liveRef, true);
  stripeHttp((url) => {
    if (url.pathname === "/v1/account") return Response.json({ id: stripeAccountId });
    if (url.pathname === `/v1/prices/${priceId}`)
      return Response.json({ id: priceId, livemode: true });
    if (url.pathname === "/v1/checkout/sessions") return Response.json(list([]));
    if (url.pathname === "/v1/invoices")
      return Response.json(list([{ ...firstInvoice, livemode: true }]));
    return Response.json(contract);
  });
  const sharedEvent = subscriptionEvent("evt_shared", id);
  await liveWebhook(sharedEvent, liveEnv.STRIPE_WEBHOOK_SECRET!, 400);
  await liveWebhook({ ...sharedEvent, livemode: true }, env.STRIPE_WEBHOOK_SECRET, 400);
  await liveWebhook({ ...sharedEvent, livemode: true }, liveEnv.STRIPE_WEBHOOK_SECRET!, 200);
  expect(await (await webRequest(badge).response).json()).toEqual({ months: 0 });
  expect(
    await (await webRequest(badge, undefined, { ...liveEnv, APP_DB: env.APP_DB }).response).json(),
  ).toEqual({ months: null });
  expect(await (await liveRequest(badge).response).json()).toEqual({ months: null });

  const headers = {
    ...liveOwner.headers,
    Cookie: "__Secure-" + liveOwner.cookie,
    Origin: liveEnv.APP_ORIGIN,
  };
  const liveSetting = supporterBadgeVisibilitySchema.parse(
    await (await liveRequest(settingsPath, { headers }).response).json(),
  );
  expect(liveSetting).toMatchObject({ supporterBadgeMonths: 0, enabled: false, revision: null });
  expect(liveSetting.intervalId).not.toBe(intervalId);
  expect(
    (
      await liveRequest(settingsPath, {
        headers,
        method: "POST",
        body: JSON.stringify({
          enabled: true,
          intervalId: liveSetting.intervalId,
          revision: null,
          viewerRef: liveSetting.viewerRef,
          consentVersion: supporterBadgeConsentVersion,
        }),
      }).response
    ).status,
  ).toBe(204);
  expect(await (await liveRequest(badge).response).json()).toEqual({ months: 0 });
  expect(
    await (
      await webRequest(badge, undefined, { ...env, STRIPE_PRICE_ID: "price_other" }).response
    ).json(),
  ).toEqual({ months: null });
});
