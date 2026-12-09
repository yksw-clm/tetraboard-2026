CREATE TABLE `payment_withdrawal_item_deletions` (
	`stripe_account_id` text NOT NULL,
	`livemode` integer NOT NULL,
	`invoice_item_id` text NOT NULL,
	`customer_id` text NOT NULL,
	`invoice_id` text,
	`event_id` text NOT NULL,
	`observed_at_ms` integer NOT NULL,
	PRIMARY KEY(`stripe_account_id`, `livemode`, `invoice_item_id`, `event_id`)
);
--> statement-breakpoint
ALTER TABLE `payment_withdrawal_reviews` ADD `capture_not_before_ms` integer;--> statement-breakpoint
ALTER TABLE `payment_withdrawal_work` ADD `charge_id` text;--> statement-breakpoint
CREATE INDEX `payment_withdrawal_work_charge` ON `payment_withdrawal_work` (`stripe_account_id`,`livemode`,`charge_id`) WHERE "payment_withdrawal_work"."charge_id" IS NOT NULL;
--> statement-breakpoint
UPDATE payment_withdrawal_work SET charge_id=json_extract(evidence,'$.chargeId')
WHERE kind='payment' AND evidence IS NOT NULL;
--> statement-breakpoint
UPDATE payment_deletion_handoff SET requested_gen=requested_gen+1,next_attempt_at_ms=0
WHERE EXISTS(SELECT 1 FROM payment_withdrawal_work w
  WHERE w.account_id=payment_deletion_handoff.account_id AND w.requested_at_ms=payment_deletion_handoff.requested_at_ms);
