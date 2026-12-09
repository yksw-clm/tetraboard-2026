import { z } from "zod";

const confirmationToken = z.string().regex(/^[a-zA-Z0-9_.-]{1,160}$/);
export const supporterCheckoutInput = z.strictObject({
  confirmationToken,
  offerVersion: z.string().min(1).max(80),
  termsAccepted: z.literal(true),
  transferConsent: z
    .strictObject({ version: z.string().max(80), accepted: z.literal(true) })
    .optional(),
});
export type SupporterCheckoutInput = z.infer<typeof supporterCheckoutInput>;

export const supporterCancellationInput = z.strictObject({ confirmationToken });
export const supporterAvatarFrameInput = z.strictObject({
  enabled: z.boolean(),
  viewerRef: z.string(),
});
export type SupporterAvatarFrameInput = z.infer<typeof supporterAvatarFrameInput>;
export type SupporterAvatarFrame = {
  available: boolean;
  enabled: boolean;
  viewerRef?: string;
};

export type SupporterOffer = {
  action:
    | "closed"
    | "link"
    | "finish_registration"
    | "confirm"
    | "resume"
    | "pending"
    | "manage"
    | "review";
  sale: "closed" | "sandbox" | "live";
  offerVersion: string | null;
  service: string;
  amount: 480;
  currency: "JPY";
  interval: "month";
  quantity: 1;
  terms: string | null;
  summary?: readonly { label: string; value: string }[] | null;
  benefits?: readonly string[] | null;
  documents: readonly { path: string; label: string; version: string }[];
  transferConsent: { version: string; text: string } | null;
  confirmationToken?: string;
  managementAvailable?: boolean;
  viewerRef?: string;
};

export type SupporterMembership = {
  active: boolean;
  until: string | null;
  cancelAtPeriodEnd: boolean;
  firstPaidAt: string | null;
  viewerRef?: string;
  supporterBadgeMonths?: number;
};

export const supporterBadgeMonthsSchema = z.int().nonnegative();
export const supporterBadgeVisibilityPath = "/account/supporter/badge-visibility";
export const supporterBadgePlayerPath = "/players/:profileId/supporter-badge";
export const publicSupporterBadgeSchema = z.strictObject({
  months: supporterBadgeMonthsSchema.nullable(),
});
export const supporterBadgeConsentVersion = "2026-12-06";
export const supporterBadgeVisibilityLabel = "公開プロフィールにバッジと連続月数を表示";
export const supporterBadgeConsentText =
  "ログインしていない人にもサポーターであることと継続月数が見えます。公開はこの連続期間に限られ、いつでも解除できます。";
const supporterBadgeSelection = z.strictObject({
  intervalId: z.uuid().nullable(),
  revision: z.uuid().nullable(),
  enabled: z.boolean(),
  viewerRef: z.string().min(1).max(128),
});
export const supporterBadgeVisibilitySchema = supporterBadgeSelection.extend({
  supporterBadgeMonths: supporterBadgeMonthsSchema.nullable(),
  badgeUntil: z.iso.datetime().nullable(),
  serverTimeMs: z.int().nonnegative().optional(),
});
export const supporterBadgeVisibilityInput = supporterBadgeSelection.extend({
  consentVersion: z.literal(supporterBadgeConsentVersion),
});
export type SupporterBadgeVisibility = z.infer<typeof supporterBadgeVisibilitySchema>;
export type SupporterBadgeVisibilityInput = z.infer<typeof supporterBadgeVisibilityInput>;

export type SupporterManagement = {
  viewerRef?: string;
  state: "none" | "review" | "ready" | "pending" | "scheduled" | "ended";
  paidThrough: string | null;
  nextRenewalAt?: string | null;
  membership: { active: boolean; until: string | null };
  acceptedAt: string | null;
  stripeConfirmedAt: string | null;
  cardUpdateAvailable: boolean;
  cardUpdateToken?: string;
  confirmationToken?: string;
};

export const supporterServiceName = "TetraBoard プレミアムサポーター";

// Premium の凍結中（ADR 0025）は false。Web と Worker は /supporter と /account/supporter を 404 にする。
export const supporterPagesPublished: boolean = false;
