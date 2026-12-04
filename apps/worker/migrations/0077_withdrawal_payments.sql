CREATE TABLE `payment_withdrawal_refunds` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`requested_at_ms` integer NOT NULL,
	`stripe_account_id` text NOT NULL,
	`livemode` integer NOT NULL,
	`payment_id` text NOT NULL,
	`charge_id` text NOT NULL,
	`amount` integer NOT NULL,
	`currency` text NOT NULL,
	`allowed_at_ms` integer NOT NULL,
	`refund_id` text,
	`status` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `payment_withdrawal_refund_charge` ON `payment_withdrawal_refunds` (`stripe_account_id`,`livemode`,`charge_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `payment_withdrawal_refund_in_flight` ON `payment_withdrawal_refunds` (`stripe_account_id`,`livemode`,`charge_id`) WHERE "payment_withdrawal_refunds"."status" IN ('unknown','pending','requires_action');--> statement-breakpoint
CREATE TABLE `payment_withdrawal_reviews` (
	`account_id` text NOT NULL,
	`requested_at_ms` integer NOT NULL,
	`stripe_account_id` text NOT NULL,
	`livemode` integer NOT NULL,
	`payment_id` text NOT NULL,
	`charge_id` text NOT NULL,
	`paid_at_ms` integer NOT NULL,
	`amount` integer NOT NULL,
	`currency` text NOT NULL,
	`generation` integer NOT NULL,
	`decision` text NOT NULL,
	`evidence_ref` text NOT NULL,
	`reviewer_id` text NOT NULL,
	`reviewed_at_ms` integer NOT NULL,
	PRIMARY KEY(`account_id`, `requested_at_ms`, `stripe_account_id`, `livemode`, `payment_id`, `generation`)
);
--> statement-breakpoint
CREATE TABLE `payment_withdrawal_work` (
	`account_id` text NOT NULL,
	`requested_at_ms` integer NOT NULL,
	`stripe_account_id` text NOT NULL,
	`livemode` integer NOT NULL,
	`kind` text NOT NULL,
	`target_id` text NOT NULL,
	`parent_id` text,
	`scheduled_gen` integer DEFAULT 0 NOT NULL,
	`pending` integer DEFAULT 1 NOT NULL,
	`issue` text,
	`cursor` text,
	`evidence` text,
	`next_attempt_at_ms` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`account_id`, `requested_at_ms`, `stripe_account_id`, `livemode`, `kind`, `target_id`)
);
--> statement-breakpoint
CREATE INDEX `payment_withdrawal_work_due` ON `payment_withdrawal_work` (`account_id`,`requested_at_ms`,`next_attempt_at_ms`);--> statement-breakpoint
ALTER TABLE `payment_deletion_handoff` ADD `next_attempt_at_ms` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `payment_deletion_handoff` ADD `lease_token` text;--> statement-breakpoint
ALTER TABLE `payment_deletion_handoff` ADD `lease_until_ms` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX `payment_withdrawal_due` ON `payment_deletion_handoff` (`next_attempt_at_ms`,`account_id`);
--> statement-breakpoint
INSERT INTO payment_deletion_handoff (account_id,requested_at_ms,updated_at_ms)
SELECT d.id,d.requested_at_ms,d.requested_at_ms FROM deleted_accounts d
WHERE EXISTS(SELECT 1 FROM payment_subscriptions p WHERE p.account_id=d.id)
  OR EXISTS(SELECT 1 FROM payment_accounts p WHERE p.account_id=d.id)
  OR EXISTS(SELECT 1 FROM payment_checkout_attempts p WHERE p.account_id=d.id)
  OR EXISTS(SELECT 1 FROM payment_checkout_sessions p WHERE p.account_id=d.id)
  OR EXISTS(SELECT 1 FROM payment_cancellation_requests p WHERE p.account_id=d.id)
ON CONFLICT DO NOTHING;
--> statement-breakpoint
UPDATE payment_deletion_handoff SET completed_gen=0 WHERE completed_gen>0;

--> statement-breakpoint
CREATE TRIGGER payment_withdrawal_link_deleted_subscription
AFTER UPDATE OF account_id ON payment_subscriptions
WHEN NEW.account_id IS NOT NULL AND OLD.account_id IS NOT NEW.account_id
  AND NOT EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase IN ('draining','sealed'))
BEGIN
  INSERT INTO payment_deletion_handoff (account_id,requested_at_ms,updated_at_ms)
  SELECT d.id,d.requested_at_ms,NEW.updated_at_ms FROM deleted_accounts d WHERE d.id=NEW.account_id
  ON CONFLICT(account_id) DO UPDATE SET requested_gen=requested_gen+1,
    next_attempt_at_ms=0,updated_at_ms=excluded.updated_at_ms
  WHERE requested_at_ms=excluded.requested_at_ms AND NOT EXISTS(
    SELECT 1 FROM payment_withdrawal_work w JOIN payment_stripe_accounts b ON b.id=1
      AND b.account_id=w.stripe_account_id AND b.livemode=w.livemode
    WHERE w.account_id=NEW.account_id AND w.requested_at_ms=excluded.requested_at_ms
      AND w.kind='contract' AND w.target_id=NEW.subscription_id);
END;

--> statement-breakpoint
-- Preserve permissions granted to in-flight withdrawal operations at the source boundary.
CREATE TRIGGER payment_withdrawal_source_seal
BEFORE UPDATE OF phase ON oauth_write_boundary
WHEN NEW.phase='sealed' AND EXISTS(
  SELECT 1 FROM payment_deletion_handoff
  WHERE lease_until_ms>CAST(unixepoch('now','subsec')*1000 AS INTEGER))
BEGIN
  SELECT RAISE(ABORT,'payment withdrawal operations are in flight');
END;
