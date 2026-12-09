import {
  accountAvatarPresetId,
  avatarPresetUrl,
  type SupporterMembership,
  type SupporterOffer,
} from "@tetraboard/protocol";
import { publicLegalPages } from "@tetraboard/protocol/legal-pages";
import { legalDocuments } from "@tetraboard/protocol/privacy";
import { expect, test } from "vitest";
import { configuredCheckoutOffer } from "../src/adapters/payments/supporterOfferVersions";
import { guestFenceFixture } from "./guestFenceFixtures";
import { db, stripeAccountId, supporterPath, webRequest } from "./paymentFixtures";
import {
  activeContract,
  checkoutInput,
  fixtureEnv,
  offer,
  post,
  registered,
  stripeOperationFixture,
  supporterOperationFixtures,
} from "./supporterOperationFixtures";

supporterOperationFixtures();

async function readOffer(settings: Env, headers?: HeadersInit) {
  const response = await webRequest(`${supporterPath}/offer`, { headers }, settings).response;
  expect(response.status).toBe(200);
  return response.json<SupporterOffer>();
}

const inactive = { active: false, until: null, cancelAtPeriodEnd: false, firstPaidAt: null };

test("Checkout の拒否と一時停止は認証したセッションの viewerRef を返す", async () => {
  const account = await registered();
  const other = await registered();
  const settings = fixtureEnv(account);
  stripeOperationFixture(() => {
    throw new Error("Unexpected Stripe call");
  });
  const input = await checkoutInput(account, settings);
  const { viewerRef } = await offer(account, settings);
  const otherViewerRef = (await offer(other, settings)).viewerRef;
  expect(viewerRef).toMatch(/^[A-Za-z0-9_-]{22}$/);
  expect(otherViewerRef).toMatch(/^[A-Za-z0-9_-]{22}$/);
  expect(otherViewerRef).not.toBe(viewerRef);

  const signedOut = await webRequest(
    `${supporterPath}/checkout`,
    { method: "POST", headers: { Origin: settings.APP_ORIGIN }, body: "{}" },
    settings,
  ).response;
  expect(signedOut.status).toBe(401);
  expect(await signedOut.json()).not.toHaveProperty("viewerRef");

  const wrongAccount = await post(other, "checkout", input, settings);
  expect(wrongAccount.status).toBe(409);
  expect(await wrongAccount.json()).toEqual({ code: "closed", viewerRef: otherViewerRef });
  const invalid = await post(account, "checkout", {}, settings);
  expect(invalid.status).toBe(400);
  expect(await invalid.json()).toEqual({ code: "invalid_input", viewerRef });
  const expired = await post(account, "checkout", { ...input, offerVersion: "old" }, settings);
  expect(expired.status).toBe(409);
  expect(await expired.json()).toEqual({ code: "confirmation_required", viewerRef });

  await db
    .prepare(`INSERT INTO payment_purchase_review_evidence
      (stripe_account_id,livemode,account_id,kind,reference,counterpart,observed_at_ms)
      VALUES (?,0,?,'paid_contracts','sub_first','sub_second',0)`)
    .bind(stripeAccountId, account.id)
    .run();
  const review = await post(account, "checkout", input, settings);
  expect(review.status).toBe(409);
  expect(await review.json()).toEqual({ code: "review", viewerRef });

  await db
    .prepare("UPDATE oauth_write_boundary SET database_id=? WHERE id=1")
    .bind("other-database")
    .run();
  const unavailable = await post(account, "checkout", input, settings);
  expect(unavailable.status).toBe(503);
  expect(await unavailable.json()).toEqual({ code: "unavailable", viewerRef });
});

test("同じ認証セッションの本人確認ヘッダー、offer、資格に同じ viewerRef を返す", async () => {
  const account = await registered();
  const other = await registered();
  const settings = fixtureEnv(account);
  const first = await offer(account, settings);
  expect(first.viewerRef).toMatch(/^[A-Za-z0-9_-]{22}$/);
  expect((await offer(account, settings)).viewerRef).toBe(first.viewerRef);
  async function membership(headers: HeadersInit) {
    const response = await webRequest(supporterPath, { headers }, settings).response;
    expect(response.status).toBe(200);
    return response.json<SupporterMembership>();
  }
  expect(await membership(account.headers)).toEqual({ ...inactive, viewerRef: first.viewerRef });
  async function session(headers: HeadersInit, viewerRef: string | undefined) {
    const response = await webRequest("/api/account/session", { headers }, settings).response;
    expect(response.status).toBe(200);
    expect(response.headers.get("X-Supporter-Viewer-Ref")).toBe(viewerRef);
    return response.json();
  }
  const profile = await db
    .prepare("SELECT publicProfileId FROM user WHERE id=?")
    .bind(account.id)
    .first<string>("publicProfileId");
  const firstSession = await session(account.headers, first.viewerRef);
  const avatarPresetId = accountAvatarPresetId(account.id);
  expect(firstSession).toEqual({
    user: {
      profileId: profile,
      name: "登録名",
      username: account.username,
      avatarPresetId,
      avatarUrl: avatarPresetUrl(avatarPresetId),
      favoriteGames: [],
      profileMessage: "",
      profileCompleted: true,
    },
  });

  const otherViewer = (await offer(other, settings)).viewerRef;
  expect(otherViewer).toMatch(/^[A-Za-z0-9_-]{22}$/);
  expect(otherViewer).not.toBe(first.viewerRef);
  expect(await membership(other.headers)).toEqual({ ...inactive, viewerRef: otherViewer });

  await db.prepare("UPDATE session SET userId=? WHERE token=?").bind(account.id, other.token).run();
  const next = await offer(other, settings);
  expect(next.action).toBe(first.action);
  expect(next.viewerRef).toMatch(/^[A-Za-z0-9_-]{22}$/);
  expect(next.viewerRef).not.toBe(first.viewerRef);
  expect(await membership(other.headers)).toEqual({ ...inactive, viewerRef: next.viewerRef });
  expect(await session(other.headers, next.viewerRef)).toEqual(firstSession);
});

test.each(["未ログイン", "ゲスト"])(
  "%s には受付中だけ連携を案内し、試験版は提示しない",
  async (visitor) => {
    const account = await registered();
    const settings = fixtureEnv(account);
    const guest = visitor === "ゲスト" ? await guestFenceFixture(db) : null;
    const cookie = guest?.request().headers.get("cookie")?.split("; ")[1];
    const headers = cookie ? { Cookie: cookie } : undefined;
    expect(await readOffer(settings, headers)).toMatchObject({
      action: "link",
      sale: "sandbox",
      offerVersion: null,
      terms: null,
      summary: null,
      benefits: null,
      transferConsent: null,
    });
    const offer = await readOffer(settings, headers);
    expect(offer).not.toHaveProperty("confirmationToken");
    expect(offer).not.toHaveProperty("viewerRef");
    const membership = await webRequest(supporterPath, { headers }, settings).response;
    expect(membership.status).toBe(guest ? 200 : 401);
    if (guest) expect(await membership.json()).toEqual(inactive);
    else expect(await membership.json()).not.toHaveProperty("viewerRef");
    const session = await webRequest("/api/account/session", { headers }, settings).response;
    expect(session.status).toBe(200);
    expect(session.headers.has("X-Supporter-Viewer-Ref")).toBe(false);
    if (guest) {
      const body = await session.json<{ user: Record<string, unknown> }>();
      expect(body.user.isGuest).toBe(true);
      expect(body.user).not.toHaveProperty("viewerRef");
    } else expect(await session.json()).toEqual({ user: null });
    for (const override of [
      { SUPPORTER_SANDBOX_ACCOUNT_ID: "" },
      { SUPPORTER_CHECKOUT_ENABLED: "false" },
      { PAYMENT_ACCOUNT_SETUP_ID: "acct_setup" },
      { STRIPE_WEBHOOK_SECRET: "" },
    ] satisfies Partial<Env>[]) {
      expect(await readOffer({ ...settings, ...override }, headers)).toMatchObject({
        action: "closed",
        sale: "closed",
      });
    }
  },
);

test("Stripe アカウントの記録と書き込み境界の両方が必要", async () => {
  const settings = fixtureEnv(await registered());
  const setWriteDatabase = (id: string) =>
    db.prepare("UPDATE oauth_write_boundary SET database_id=? WHERE id=1").bind(id).run();
  await setWriteDatabase("other");
  expect((await readOffer(settings)).action).toBe("closed");
  await setWriteDatabase(settings.OAUTH_WRITE_DB_ID);
  await db.prepare("DELETE FROM payment_stripe_accounts").run();
  expect((await readOffer(settings)).action).toBe("closed");
});

test.each(["初回設定前", "引き継ぎ確認待ち"])(
  "%s は本人に版を提示できる受付中だけ設定へ案内する",
  async (phase) => {
    const tester = await registered();
    const settings = fixtureEnv(tester);
    const account = phase === "引き継ぎ確認待ち" ? (await guestFenceFixture(db)).target : tester;
    if (phase === "初回設定前") {
      await db.prepare("UPDATE user SET profileCompleted=0 WHERE id=?").bind(account.id).run();
    } else {
      await db
        .prepare("UPDATE account SET userId=? WHERE userId=?")
        .bind(account.id, tester.id)
        .run();
    }
    expect(
      (await readOffer({ ...settings, SUPPORTER_SANDBOX_ACCOUNT_ID: "other" }, account.headers))
        .action,
    ).toBe("closed");
    const selected = { ...settings, SUPPORTER_SANDBOX_ACCOUNT_ID: account.id };
    expect((await readOffer(selected, account.headers)).action).toBe("finish_registration");
    expect(
      (await readOffer({ ...selected, SUPPORTER_CHECKOUT_ENABLED: "false" }, account.headers))
        .action,
    ).toBe("closed");
  },
);

const v1 = "sandbox-2026-12-03-v1";
const v2 = "sandbox-2026-12-06-v2";
const v3 = "sandbox-2026-12-06-v3";
const oldService = "TetraBoard サポーター";
const premiumService = "TetraBoard プレミアムサポーター";

test.each([
  [v1, oldService, ["2026-12-03", "2026-12-03", "2026-12-03"]],
  [v2, oldService, ["2026-12-03", "2026-12-06", "2026-12-03"]],
  [v3, premiumService, ["2026-12-06", "2026-12-06-r2", "2026-12-06"]],
] as const)(
  "%s の表示・同意条件を本人に提示し、同じ版の申込を再開する",
  async (version, service, documentVersions) => {
    const account = await registered();
    const settings = { ...fixtureEnv(account), SUPPORTER_CHECKOUT_OFFER_VERSION: version };
    const current = await offer(account, settings);
    expect(current).toMatchObject({
      action: "confirm",
      sale: "sandbox",
      offerVersion: version,
      service,
      amount: 480,
      currency: "JPY",
      interval: "month",
      quantity: 1,
      transferConsent: {
        version: "sandbox-stripe-2026-12-03-v1",
        text: "Stripe にテスト決済のための照合情報を提供することに同意します。",
      },
      confirmationToken: expect.any(String),
    });
    expect(current.summary?.[0]).toEqual({
      label: "サービス",
      value: `${service}（テスト決済専用）`,
    });
    expect(current.terms).toContain(`${service}1契約、カード払いで月額480円。`);
    expect(current.documents).toEqual(
      publicLegalPages.map(({ label, path }, index) => ({
        label,
        path,
        version: documentVersions[index],
      })),
    );
    if (version === v1) expect(current.benefits).toEqual([]);
    else
      expect(current.benefits).toEqual([
        "継続期間を確認できた場合に、マイページでサポーターバッジと連続月数を表示します。公開プロフィールへの表示は、購入後にマイページで選べます。",
      ]);
    await db
      .prepare(`INSERT INTO payment_checkout_attempts
    (id,account_id,correlator,confirmation_hash,offer_version,accepted_at_ms,origin,
      stripe_account_id,livemode,price_id,params_json,expires_at_ms,send_before_ms)
    VALUES('offer-test',?,?, 'fixture',?,0,'https://example.test','acct_fixture',0,
      'price_fixture','{}',0,0)`)
      .bind(account.id, account.ref, version)
      .run();
    expect(await offer(account, settings)).toMatchObject({
      action: "resume",
      confirmationToken: expect.any(String),
    });
    const switched = { ...settings, SUPPORTER_CHECKOUT_OFFER_VERSION: version === v3 ? v2 : v3 };
    expect(await offer(account, switched)).toMatchObject({ action: "review" });
    await db
      .prepare("UPDATE payment_checkout_attempts SET state='complete' WHERE id='offer-test'")
      .run();
    expect((await offer(account, settings)).action).toBe("pending");
    await activeContract(account, "sub_offer_test", Date.now() + 60_000);
    expect((await offer(account, switched)).action).toBe("manage");
    expect((await offer(account)).action).toBe("manage");
  },
);

test("v3 は明示設定・受付中・対象本人のサンドボックスだけに提示する", async () => {
  const account = await registered();
  const other = await registered();
  const base = fixtureEnv(account);
  for (const version of [undefined, "unknown"]) {
    const configured = configuredCheckoutOffer(
      { ...base, SUPPORTER_CHECKOUT_OFFER_VERSION: version },
      account.id,
    );
    expect(configured?.version).toBe(v1);
  }
  const selected = { ...base, SUPPORTER_CHECKOUT_OFFER_VERSION: v3 };
  const closed = {
    action: "closed",
    sale: "closed",
    offerVersion: null,
    service: premiumService,
    documents: publicLegalPages.map(({ kind, label, path }) => ({
      label,
      path,
      version: legalDocuments[kind].version,
    })),
  };
  expect(await offer(other, selected)).toMatchObject(closed);
  expect(await offer(account, { ...selected, SUPPORTER_CHECKOUT_ENABLED: "false" })).toMatchObject(
    closed,
  );

  const live: Env = {
    ...selected,
    APP_ORIGIN: "https://tetraboard.net",
    STRIPE_SECRET_KEY: "sk_live_fixture",
  };
  expect(configuredCheckoutOffer(live, account.id)).toBeNull();
  expect(await offer(account, live)).toMatchObject(closed);
});

test("本番の新しい提示版は現行の3文書と特典を示し、受付停止中は発行しない", async () => {
  const account = await registered();
  const live: Env = {
    ...fixtureEnv(account),
    APP_ORIGIN: "https://tetraboard.net",
    STRIPE_SECRET_KEY: "sk_live_fixture",
    SUPPORTER_CHECKOUT_OFFER_VERSION: "live-2026-12-11-v1",
  };
  const closed: Env = { ...live, SUPPORTER_CHECKOUT_ENABLED: "false" };
  expect(configuredCheckoutOffer(closed, account.id)).toBeNull();
  expect(await offer(account, closed)).toMatchObject({ action: "closed", transferConsent: null });
  const configured = configuredCheckoutOffer(live, account.id);
  expect(configured).toMatchObject({
    channel: "live",
    service: premiumService,
    benefits: [
      expect.stringContaining("Premium"),
      expect.stringContaining("ログインしていない方にも枠が見え"),
      expect.stringContaining("ヘッダー画像"),
      expect.stringContaining("サポーターバッジと連続月数"),
    ],
    transfer: {
      decision: "required",
      version: "stripe-2026-12-11-v1",
      text: expect.stringContaining("日本国外で取り扱うことに同意します"),
    },
  });
  expect(configured?.documents).toEqual(
    publicLegalPages.map(({ kind, path, label }) => ({
      path,
      label,
      version: legalDocuments[kind].version,
    })),
  );
});

test("本番の受付は、本人限定の設定がある間はその本人だけに提示版を出す", async () => {
  const account = await registered();
  const other = await registered();
  const live: Env = {
    ...fixtureEnv(account),
    APP_ORIGIN: "https://tetraboard.net",
    STRIPE_SECRET_KEY: "sk_live_fixture",
    SUPPORTER_CHECKOUT_OFFER_VERSION: "live-2026-12-11-v1",
  };
  const limited: Env = { ...live, SUPPORTER_LIVE_ACCOUNT_ID: account.id };
  expect(configuredCheckoutOffer(limited, account.id)?.version).toBe("live-2026-12-11-v1");
  expect(configuredCheckoutOffer(limited, other.id)).toBeNull();
  expect(configuredCheckoutOffer(limited, null)).toBeNull();
  const unset: Env = { ...limited, SUPPORTER_CHECKOUT_ENABLED: undefined };
  expect(configuredCheckoutOffer(unset, account.id)).toBeNull();
  expect(configuredCheckoutOffer(live, other.id)?.version).toBe("live-2026-12-11-v1");
  expect(configuredCheckoutOffer(live, null)?.version).toBe("live-2026-12-11-v1");
});

test("新しいサンドボックス提示版は国外取扱いへの同意を別に要求する", async () => {
  const account = await registered();
  const settings = {
    ...fixtureEnv(account),
    SUPPORTER_CHECKOUT_OFFER_VERSION: "sandbox-2026-12-11-v1",
  };
  const current = await offer(account, settings);
  expect(current).toMatchObject({
    action: "confirm",
    transferConsent: {
      version: "sandbox-stripe-2026-12-11-v1",
      text: expect.stringContaining("日本国外"),
    },
    summary: expect.arrayContaining([
      { label: "料金", value: expect.stringContaining("月額480円（支払総額）") },
      { label: "通常解約", value: expect.stringContaining("次の更新日時より前") },
    ]),
  });
  const input = await checkoutInput(account, settings);
  for (const transferConsent of [
    undefined,
    { version: "sandbox-stripe-2026-12-03-v1", accepted: true },
  ]) {
    expect((await post(account, "checkout", { ...input, transferConsent }, settings)).status).toBe(
      409,
    );
  }
});
