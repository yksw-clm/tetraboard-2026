import type { SupporterOffer } from "@tetraboard/protocol";
import { publicLegalPages } from "@tetraboard/protocol/legal-pages";
import { legalDocuments } from "@tetraboard/protocol/privacy";
import { paymentConfig } from "./config";
import type { SupporterEnvironment } from "./supporterAccess";

export type CheckoutOfferVersion = {
  channel: "sandbox" | "live";
  version: string;
  service: string;
  terms: string;
  summary: readonly { label: string; value: string }[];
  benefits: readonly string[];
  checkoutText: string;
  documents: SupporterOffer["documents"];
  transfer: { decision: "required"; version: string; text: string } | { decision: "not_required" };
};

export const supporterDocumentLinks = publicLegalPages.map(({ kind, path, label }) => ({
  path,
  label,
  version: legalDocuments[kind].version,
}));

const sandboxDocumentLinks = publicLegalPages.map(({ path, label }) => ({
  path,
  label,
  version: "2026-12-03",
}));

const sandboxOffer: CheckoutOfferVersion = {
  channel: "sandbox",
  version: "sandbox-2026-12-03-v1",
  service: "TetraBoard サポーター",
  documents: sandboxDocumentLinks,
  transfer: {
    decision: "required",
    version: "sandbox-stripe-2026-12-03-v1",
    text: "Stripe にテスト決済のための照合情報を提供することに同意します。",
  },
  terms:
    "テスト決済専用です。TetraBoard サポーター1契約、カード払いで月額480円。毎月自動更新され、12か月継続の合計は5,760円です。通常解約は期間末に反映し、日割り返金はありません。退会は受付時に資格が終了し、受付後に確定した決済は返金対象です。18歳未満は法定代理人の同意が必要です。Stripe の最終確認前に内容の訂正や中止ができます。テストカードを使用してください。",
  summary: [
    { label: "サービス", value: "TetraBoard サポーター（テスト決済専用）" },
    { label: "数量", value: "1契約" },
    {
      label: "料金",
      value: "月額480円（支払総額）。12か月続けた場合の支払総額の目安は5,760円です。",
    },
    {
      label: "支払方法",
      value:
        "クレジットカード。カード情報は Stripe の画面で入力します。テストカードを使用してください。",
    },
    {
      label: "契約期間と更新",
      value: "期間の定めはありません。解約するまで1か月ごとに自動で更新します。",
    },
    {
      label: "通常解約",
      value:
        "マイページからいつでも申し込めます。支払い済み期間の終わりまで有効で、日割りの返金はありません。",
    },
    {
      label: "退会",
      value: "退会の受付時に契約と資格が終わります。受付後に確定した決済は全額を返金します。",
    },
    {
      label: "18歳未満の方",
      value: "保護者（法定代理人）の同意を得てから申し込んでください。",
    },
    {
      label: "支払と提供の時期",
      value: "テスト用の条件です。本番の条件は販売開始前に確定します。",
    },
  ],
  benefits: [],
  checkoutText:
    "テスト決済専用。TetraBoard サポーター1契約、月額480円（12か月で5,760円）、カード払いで毎月自動更新。通常解約は期間末、日割り返金なし。退会受付時に資格終了、受付後に確定した決済は返金対象。18歳未満は法定代理人の同意が必要です。確定前にこの画面で入力を訂正するか、サイトへ戻って中止できます。テストカードを使用してください。",
};

const sandboxBadgeOffer: CheckoutOfferVersion = {
  ...sandboxOffer,
  version: "sandbox-2026-12-06-v2",
  documents: sandboxDocumentLinks.map((document) =>
    document.path === "/privacy" ? { ...document, version: "2026-12-06" } : document,
  ),
  benefits: [
    "継続期間を確認できた場合に、マイページでサポーターバッジと連続月数を表示します。公開プロフィールへの表示は、購入後にマイページで選べます。",
  ],
  checkoutText: `${sandboxOffer.checkoutText} サポーターバッジと連続月数は、継続期間が確認できた場合にマイページで表示します。`,
};

const sandboxPremiumService = "TetraBoard プレミアムサポーター";
const sandboxPremiumOffer: CheckoutOfferVersion = {
  ...sandboxBadgeOffer,
  version: "sandbox-2026-12-06-v3",
  service: sandboxPremiumService,
  // この提示版が参照する3文書の版を固定する。
  documents: publicLegalPages.map(({ kind, path, label }) => ({
    path,
    label,
    version: kind === "privacy" ? "2026-12-06-r2" : "2026-12-06",
  })),
  terms: sandboxBadgeOffer.terms.replace(sandboxBadgeOffer.service, sandboxPremiumService),
  summary: sandboxBadgeOffer.summary.map(({ label, value }) => ({
    label,
    value: value.replace(sandboxBadgeOffer.service, sandboxPremiumService),
  })),
  checkoutText: sandboxBadgeOffer.checkoutText.replace(
    sandboxBadgeOffer.service,
    sandboxPremiumService,
  ),
};

const sandboxOffers = [sandboxOffer, sandboxBadgeOffer, sandboxPremiumOffer];

// 本番向けに承認された文面・文書版・提供同意の判定は、版を追加して固定します。
const approvedLiveOffers: readonly CheckoutOfferVersion[] = [];

export function configuredCheckoutOffer(env: SupporterEnvironment, accountId: string | null) {
  const config = paymentConfig(env);
  if (!config || env.PAYMENT_ACCOUNT_SETUP_ID || env.SUPPORTER_CHECKOUT_ENABLED !== "true")
    return null;
  if (config.livemode)
    return (
      approvedLiveOffers.find(
        (offer) =>
          offer.channel === "live" && offer.version === env.SUPPORTER_CHECKOUT_OFFER_VERSION,
      ) ?? null
    );
  if (!accountId || accountId !== env.SUPPORTER_SANDBOX_ACCOUNT_ID) return null;
  return (
    sandboxOffers.find((offer) => offer.version === env.SUPPORTER_CHECKOUT_OFFER_VERSION) ??
    sandboxOffer
  );
}
