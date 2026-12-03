CREATE TABLE `payment_invoice_observations` (
	`subscription_id` text NOT NULL,
	`generation` integer NOT NULL,
	`stripe_account_id` text NOT NULL,
	`livemode` integer NOT NULL,
	`invoice_id` text NOT NULL,
	`customer_id` text NOT NULL,
	`correlator` text NOT NULL,
	`price_id` text NOT NULL,
	`paid_at_ms` integer NOT NULL,
	`amount_paid` integer NOT NULL,
	`period_start_ms` integer NOT NULL,
	`period_end_ms` integer NOT NULL,
	PRIMARY KEY(`subscription_id`, `generation`, `stripe_account_id`, `livemode`, `invoice_id`)
);
--> statement-breakpoint
CREATE TABLE `payment_purchase_review_evidence` (
	`generation` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`stripe_account_id` text NOT NULL,
	`livemode` integer NOT NULL,
	`account_id` text NOT NULL,
	`kind` text NOT NULL,
	`reference` text NOT NULL,
	`counterpart` text NOT NULL,
	`observed_at_ms` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `payment_purchase_review_fact` ON `payment_purchase_review_evidence` (`stripe_account_id`,`livemode`,`account_id`,`kind`,`reference`,`counterpart`);--> statement-breakpoint
CREATE INDEX `payment_purchase_review_generation` ON `payment_purchase_review_evidence` (`stripe_account_id`,`livemode`,`account_id`,`generation`);--> statement-breakpoint
CREATE TABLE `payment_purchase_review_resolutions` (
	`stripe_account_id` text NOT NULL,
	`livemode` integer NOT NULL,
	`account_id` text NOT NULL,
	`generation` integer NOT NULL,
	`resolved_by` text NOT NULL,
	`resolved_at_ms` integer NOT NULL,
	PRIMARY KEY(`stripe_account_id`, `livemode`, `account_id`, `generation`)
);
--> statement-breakpoint
CREATE TABLE `payment_withdrawal_invoices` (
	`stripe_account_id` text NOT NULL,
	`livemode` integer NOT NULL,
	`invoice_id` text NOT NULL,
	`account_id` text NOT NULL,
	`withdrawal_requested_at_ms` integer NOT NULL,
	`subscription_id` text NOT NULL,
	`customer_id` text NOT NULL,
	`price_id` text NOT NULL,
	`paid_at_ms` integer NOT NULL,
	`amount_paid` integer NOT NULL,
	`observed_at_ms` integer NOT NULL,
	PRIMARY KEY(`stripe_account_id`, `livemode`, `invoice_id`, `account_id`, `withdrawal_requested_at_ms`)
);
--> statement-breakpoint
CREATE INDEX `payment_withdrawal_invoices_receipt` ON `payment_withdrawal_invoices` (`account_id`,`withdrawal_requested_at_ms`);--> statement-breakpoint
ALTER TABLE `payment_subscriptions` ADD `reconciled_price_id` text;--> statement-breakpoint
ALTER TABLE `payment_subscriptions` ADD `checkout_consent` text;--> statement-breakpoint
ALTER TABLE `payment_subscriptions` ADD `management_conflict_at_ms` integer;
--> statement-breakpoint
-- Checkout 枠の解放や契約終了で、既に観測した重複を解除しません。
INSERT INTO payment_purchase_review_evidence
  (stripe_account_id,livemode,account_id,kind,reference,counterpart,observed_at_ms)
SELECT a.stripe_account_id,a.livemode,a.account_id,'checkout_session',s.session_id,a.id,
  COALESCE(s.checked_at_ms,a.accepted_at_ms)
FROM payment_checkout_attempts a JOIN payment_checkout_sessions s ON s.attempt_id=a.id
  AND s.stripe_account_id=a.stripe_account_id AND s.livemode=a.livemode AND s.account_id=a.account_id
WHERE s.status='complete' AND s.verified=1 AND s.subscription_id IS NOT NULL
  AND EXISTS(SELECT 1 FROM payment_checkout_sessions other WHERE other.attempt_id=a.id
    AND other.account_id=a.account_id AND other.stripe_account_id=a.stripe_account_id AND other.livemode=a.livemode
    AND other.status='complete' AND other.verified=1 AND other.subscription_id IS NOT NULL AND other.session_id<>s.session_id)
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO payment_purchase_review_evidence
  (stripe_account_id,livemode,account_id,kind,reference,counterpart,observed_at_ms)
SELECT binding.account_id,binding.livemode,a.account_id,'paid_contracts',a.subscription_id,b.subscription_id,
  MAX(a.updated_at_ms,b.updated_at_ms)
FROM payment_stripe_accounts binding
JOIN payment_subscriptions a ON binding.id=1
JOIN payment_subscriptions b ON b.account_id=a.account_id AND a.subscription_id<b.subscription_id
WHERE a.match_state IN ('matched','deleted_account') AND b.match_state IN ('matched','deleted_account')
  AND a.first_paid_at_ms IS NOT NULL AND b.first_paid_at_ms IS NOT NULL
  AND a.first_paid_at_ms<MIN(b.paid_through_ms,COALESCE(b.ended_at_ms,b.paid_through_ms))
  AND b.first_paid_at_ms<MIN(a.paid_through_ms,COALESCE(a.ended_at_ms,a.paid_through_ms))
ON CONFLICT DO NOTHING;
--> statement-breakpoint
WITH accepted AS (
  SELECT s.subscription_id,MAX(s.price_id) AS price_id
  FROM payment_checkout_sessions s JOIN payment_checkout_attempts a ON s.attempt_id=a.id
  JOIN payment_stripe_accounts binding ON binding.id=1 AND binding.account_id=a.stripe_account_id AND binding.livemode=a.livemode
  JOIN payment_subscriptions p ON p.subscription_id=s.subscription_id AND p.account_id=a.account_id
    AND p.stripe_customer_id=s.customer_id
  JOIN payment_accounts owner ON owner.account_id=a.account_id AND owner.correlator=a.correlator
  WHERE p.match_state IN ('matched','deleted_account')
    AND s.status='complete' AND s.verified=1 AND s.terms_consent='accepted' AND s.issue IS NULL
    AND s.expires_at_ms=a.expires_at_ms
    AND s.stripe_account_id=a.stripe_account_id AND s.livemode=a.livemode AND s.price_id=a.price_id
    AND s.account_id=a.account_id AND s.correlator=a.correlator
    AND (a.customer_id IS NULL OR a.customer_id=s.customer_id)
    AND (owner.stripe_customer_id IS NULL OR owner.stripe_customer_id=s.customer_id)
    AND a.first_sent_at_ms BETWEEN a.accepted_at_ms AND a.expires_at_ms AND LENGTH(a.confirmation_hash)=64
    AND (a.offer_version<>'sandbox-2026-12-03-v1' OR a.transfer_version='sandbox-stripe-2026-12-03-v1')
    AND NOT EXISTS(SELECT 1 FROM payment_checkout_sessions conflicting
      WHERE conflicting.subscription_id=s.subscription_id AND conflicting.session_id<>s.session_id
        AND conflicting.stripe_account_id=s.stripe_account_id AND conflicting.livemode=s.livemode
        AND (conflicting.attempt_id IS NOT NULL OR conflicting.correlator IS NOT NULL))
  GROUP BY s.subscription_id
)
UPDATE payment_subscriptions SET checkout_consent='accepted',
  reconciled_price_id=(SELECT price_id FROM accepted WHERE subscription_id=payment_subscriptions.subscription_id)
WHERE subscription_id IN (SELECT subscription_id FROM accepted);
--> statement-breakpoint
UPDATE payment_subscriptions SET checkout_consent='unverified',member_until_ms=NULL,
  requested_gen=requested_gen+1,next_attempt_at_ms=NULL,reconciliation_progress=NULL
WHERE checkout_consent IS NULL AND EXISTS (SELECT 1 FROM payment_checkout_sessions cs
  WHERE cs.subscription_id=payment_subscriptions.subscription_id
    AND (cs.attempt_id IS NOT NULL OR cs.correlator IS NOT NULL
      OR cs.issue IN ('missing_confirmation','missing_stripe_terms')));
--> statement-breakpoint
-- Session の観測前でも、支払期間開始と送信済み申込が重なる契約は由来を再確認します。
UPDATE payment_subscriptions AS p SET checkout_consent='pending',member_until_ms=NULL,
  requested_gen=requested_gen+1,next_attempt_at_ms=NULL,reconciliation_progress=NULL
WHERE p.checkout_consent IS NULL AND p.first_paid_at_ms IS NOT NULL
  AND EXISTS(SELECT 1 FROM payment_checkout_attempts a WHERE a.account_id=p.account_id
    AND a.first_sent_at_ms IS NOT NULL AND p.first_paid_at_ms BETWEEN a.accepted_at_ms-300000 AND a.expires_at_ms+300000);
--> statement-breakpoint
-- 先に照合済みで、同じ本人の申込より前の契約だけ旧契約として引き継ぎます。
UPDATE payment_subscriptions AS p SET checkout_consent='legacy'
WHERE p.checkout_consent IS NULL AND p.match_state IN ('matched','deleted_account')
  AND p.reconciled_at_ms IS NOT NULL
  AND EXISTS (SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase IN ('open','preparing'))
  AND NOT EXISTS(SELECT 1 FROM payment_checkout_attempts a WHERE a.account_id=p.account_id
    AND a.first_sent_at_ms IS NOT NULL AND a.accepted_at_ms<=COALESCE(p.first_paid_at_ms,p.reconciled_at_ms)+300000);
--> statement-breakpoint
-- 既に退会済みの支払を履歴から再取得し、請求識別子を記録します。
UPDATE payment_subscriptions SET requested_gen=requested_gen+1,next_attempt_at_ms=NULL,reconciliation_progress=NULL
WHERE EXISTS (SELECT 1 FROM deleted_accounts d WHERE d.id=payment_subscriptions.account_id);
--> statement-breakpoint
UPDATE payment_subscriptions SET requested_gen=requested_gen+1,next_attempt_at_ms=NULL,reconciliation_progress=NULL
WHERE reconciliation_progress IS NOT NULL;
