ALTER TABLE `payment_checkout_sessions` ADD `observation_revision` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `payment_checkout_sessions` ADD `consent_offer_version` text;--> statement-breakpoint
ALTER TABLE `payment_invoice_observations` ADD `billing_reason` text;--> statement-breakpoint
ALTER TABLE `payment_invoice_observations` ADD `finalized_at_ms` integer;--> statement-breakpoint
ALTER TABLE `payment_subscriptions` ADD `checkout_retry` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
-- 既存の肯定済み Session が特定の申込条件を証明するときだけ、その版を保持します。
WITH proof AS (
  SELECT s.session_id,a.offer_version
  FROM payment_checkout_sessions s
  JOIN payment_checkout_attempts a ON a.id=s.attempt_id
    AND a.stripe_account_id=s.stripe_account_id AND a.livemode=s.livemode
    AND a.account_id=s.account_id AND a.correlator=s.correlator AND a.price_id=s.price_id
  JOIN payment_stripe_accounts b ON b.id=1 AND b.account_id=s.stripe_account_id AND b.livemode=s.livemode
  JOIN payment_accounts p ON p.account_id=a.account_id AND p.correlator=a.correlator
  WHERE s.status='complete' AND s.verified=1 AND s.issue IS NULL AND s.terms_consent='accepted'
    AND s.subscription_id IS NOT NULL AND s.customer_id IS NOT NULL
    AND (p.stripe_customer_id IS NULL OR p.stripe_customer_id=s.customer_id)
    AND (a.customer_id IS NULL OR a.customer_id=s.customer_id)
    AND s.expires_at_ms=a.expires_at_ms AND a.first_sent_at_ms BETWEEN a.accepted_at_ms AND a.expires_at_ms-1
    AND LENGTH(a.confirmation_hash)=64 AND a.offer_version<>''
    AND (a.offer_version<>'sandbox-2026-12-03-v1' OR a.transfer_version='sandbox-stripe-2026-12-03-v1')
    AND NOT EXISTS(SELECT 1 FROM payment_checkout_sessions other
      WHERE other.session_id<>s.session_id AND other.stripe_account_id=s.stripe_account_id AND other.livemode=s.livemode
        AND (other.subscription_id=s.subscription_id OR (other.attempt_id=s.attempt_id AND other.status='complete'))
        AND (other.attempt_id IS NOT NULL OR other.correlator IS NOT NULL))
    AND NOT EXISTS(SELECT 1 FROM payment_subscriptions c WHERE c.subscription_id=s.subscription_id
      AND (c.account_id IS NOT NULL AND c.account_id<>s.account_id
        OR c.stripe_customer_id IS NOT NULL AND c.stripe_customer_id<>s.customer_id
        OR c.reconciled_price_id IS NOT NULL AND c.reconciled_price_id<>s.price_id))
    AND NOT EXISTS(SELECT 1 FROM payment_accounts other
      WHERE other.stripe_customer_id=s.customer_id AND other.account_id<>s.account_id)
)
UPDATE payment_checkout_sessions SET consent_offer_version=(SELECT offer_version FROM proof WHERE proof.session_id=payment_checkout_sessions.session_id)
WHERE session_id IN (SELECT session_id FROM proof);
--> statement-breakpoint
-- 契約側の状態だけを持つ旧行からは証跡を作らず、Stripe に照合し直します。
UPDATE payment_subscriptions AS s SET checkout_consent='unverified',member_until_ms=NULL,checkout_retry=1
WHERE s.checkout_consent='accepted' AND NOT EXISTS(
  SELECT 1 FROM payment_checkout_sessions p JOIN payment_stripe_accounts b
    ON b.id=1 AND p.stripe_account_id=b.account_id AND p.livemode=b.livemode
  WHERE p.subscription_id=s.subscription_id AND p.account_id=s.account_id AND p.customer_id=s.stripe_customer_id
    AND p.consent_offer_version IS NOT NULL);
--> statement-breakpoint
-- 請求の分類を持たない旧途中経過は再取得し、すでに受付済みの解約も履歴を照合します。
UPDATE payment_subscriptions AS s SET requested_gen=requested_gen+1,next_attempt_at_ms=NULL,reconciliation_progress=NULL
WHERE reconciliation_progress IS NOT NULL OR lease_token IS NOT NULL OR checkout_retry=1
  OR EXISTS(SELECT 1 FROM payment_cancellation_requests c JOIN payment_stripe_accounts b
    ON b.id=1 AND c.stripe_account_id=b.account_id AND c.livemode=b.livemode
    WHERE c.subscription_id=s.subscription_id AND c.status<>'withdrawn');
