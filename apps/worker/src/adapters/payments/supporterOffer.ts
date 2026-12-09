import { hasPurchaseReview, purchaseReviewPending } from "./purchaseReview";
import { supporterServiceName, type SupporterOffer } from "@tetraboard/protocol";
import { digest } from "../../crypto";
import { checkoutConfirmationMs, checkoutContractBlock, checkoutSlot } from "./checkoutStore";
import { paymentConfig } from "./config";
import { readRecordedStripeAccount } from "./stripeAccountBinding";
import {
  databaseNow,
  paymentWritesOpen,
  readPaymentOwner,
  supporterSessionSql,
  supporterWritesAvailable,
  validSupporterSession,
  type SupporterEnvironment,
  type SupporterIdentity,
} from "./supporterAccess";

import {
  configuredCheckoutOffer,
  supporterDocumentLinks,
  type CheckoutOfferVersion,
} from "./supporterOfferVersions";

export async function supporterOffer(
  env: SupporterEnvironment,
  identity: SupporterIdentity | null,
) {
  const db = env.APP_DB;
  const config = paymentConfig(env);
  const configured = configuredCheckoutOffer(env, identity?.accountId ?? null);
  const sandboxLink =
    !identity &&
    config?.livemode === false &&
    !env.PAYMENT_ACCOUNT_SETUP_ID &&
    env.SUPPORTER_CHECKOUT_ENABLED === "true" &&
    Boolean(env.SUPPORTER_SANDBOX_ACCOUNT_ID);
  const sale = Boolean(
    config &&
    (configured || sandboxLink) &&
    (await readRecordedStripeAccount(db, config.livemode)) &&
    (await supporterWritesAvailable(env)),
  );
  const offer = describeOffer(sale ? configured : null, identity !== null);
  if (!identity) return sale && sandboxLink ? { ...offer, action: "link", sale: "sandbox" } : offer;
  if (!(await validSupporterSession(env, identity))) {
    return sale ? { ...offer, action: "finish_registration" } : offer;
  }

  const contract = await hasManagedContract(db, identity.accountId);
  if (await hasPurchaseReview(db, identity.accountId))
    return {
      ...offer,
      action: "review",
      managementAvailable: Boolean(contract),
    } satisfies SupporterOffer;
  if (contract) return { ...offer, action: "manage" } satisfies SupporterOffer;
  if (!sale || !config || !configured) return offer;

  const owner = await readPaymentOwner(db, identity.accountId, config.correlationSecret);
  const slot = await checkoutSlot(db, identity.accountId);
  if (
    !owner.valid ||
    (slot && (slot.offer_version !== configured.version || slot.state === "review"))
  )
    return { ...offer, action: "review" } satisfies SupporterOffer;
  if (
    await db
      .prepare(`SELECT 1 WHERE ${checkoutContractBlock("?1", "?2")}`)
      .bind(identity.accountId, owner.correlator)
      .first()
  )
    return { ...offer, action: "pending" } satisfies SupporterOffer;
  if (slot?.state === "complete" || slot?.state === "expired")
    return { ...offer, action: "pending" } satisfies SupporterOffer;
  const token = await issueConfirmation(env, identity, configured.version);
  return token
    ? ({
        ...offer,
        action: slot ? "resume" : "confirm",
        confirmationToken: token,
      } satisfies SupporterOffer)
    : offer;
}

async function issueConfirmation(
  env: SupporterEnvironment,
  identity: SupporterIdentity,
  version: string,
) {
  const token = crypto.randomUUID();
  const result = await env.APP_DB.prepare(`INSERT INTO payment_checkout_confirmations
    (token_hash,account_id,session_id,offer_version,attempt_id,expires_at_ms)
    SELECT ?3,?1,?2,?4,(SELECT id FROM payment_checkout_attempts WHERE account_id=?1 AND holds_slot=1),
      ${databaseNow}+?5 WHERE ${supporterSessionSql("?1", "?2")} AND ${paymentWritesOpen(env)} AND NOT (${purchaseReviewPending("?1")})`)
    .bind(
      identity.accountId,
      identity.sessionId,
      await digest(token),
      version,
      checkoutConfirmationMs,
    )
    .run();
  return result.meta.changes === 1 ? token : null;
}

function hasManagedContract(db: D1Database, accountId: string) {
  return db
    .prepare(`SELECT 1 FROM payment_subscriptions
    WHERE account_id=?1 AND match_state='matched' AND status IS NOT NULL
      AND status NOT IN ('canceled','incomplete_expired') AND ended_at_ms IS NULL
      UNION ALL SELECT 1 FROM payment_cancellation_requests WHERE account_id=?1 AND status='pending' LIMIT 1`)
    .bind(accountId)
    .first();
}

function describeOffer(configured: CheckoutOfferVersion | null, signedIn: boolean): SupporterOffer {
  return {
    action: configured && !signedIn ? "link" : "closed",
    sale: configured?.channel ?? "closed",
    offerVersion: configured?.version ?? null,
    service: configured?.service ?? supporterServiceName,
    amount: 480,
    currency: "JPY",
    interval: "month",
    quantity: 1,
    terms: configured?.terms ?? null,
    summary: configured?.summary ?? null,
    benefits: configured?.benefits ?? null,
    transferConsent:
      configured?.transfer.decision === "required"
        ? { version: configured.transfer.version, text: configured.transfer.text }
        : null,
    documents: configured?.documents ?? supporterDocumentLinks,
  };
}
