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
};

export type SupporterManagement = {
  viewerRef?: string;
  state: "none" | "review" | "ready" | "pending" | "scheduled" | "ended";
  paidThrough: string | null;
  membership: { active: boolean; until: string | null };
  acceptedAt: string | null;
  stripeConfirmedAt: string | null;
  cardUpdateAvailable: boolean;
  cardUpdateToken?: string;
  confirmationToken?: string;
};

export const supporterServiceName = "TetraBoard サポーター";
