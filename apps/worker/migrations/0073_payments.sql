CREATE TABLE `payment_accounts` (
	`account_id` text PRIMARY KEY NOT NULL,
	`correlator` text NOT NULL,
	`stripe_customer_id` text,
	`created_at_ms` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `payment_accounts_correlator_unique` ON `payment_accounts` (`correlator`);--> statement-breakpoint
CREATE UNIQUE INDEX `payment_accounts_stripe_customer_id_unique` ON `payment_accounts` (`stripe_customer_id`);--> statement-breakpoint
CREATE TABLE `payment_reconciliation_runs` (
	`name` text PRIMARY KEY NOT NULL,
	`phase` text DEFAULT 'stripe' NOT NULL,
	`cursor` text,
	`started_at_ms` integer NOT NULL,
	`updated_at_ms` integer NOT NULL,
	`completed_at_ms` integer
);
--> statement-breakpoint
CREATE TABLE `payment_stripe_accounts` (
	`id` integer PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`livemode` integer NOT NULL,
	`recorded_at_ms` integer NOT NULL,
	CONSTRAINT "payment_stripe_accounts_singleton" CHECK("payment_stripe_accounts"."id"=1)
);
--> statement-breakpoint
CREATE TABLE `payment_subscriptions` (
	`subscription_id` text PRIMARY KEY NOT NULL,
	`account_id` text,
	`stripe_customer_id` text,
	`match_state` text,
	`status` text,
	`cancel_at_period_end` integer DEFAULT false NOT NULL,
	`current_period_end_ms` integer,
	`ended_at_ms` integer,
	`paid_through_ms` integer,
	`first_paid_at_ms` integer,
	`member_until_ms` integer,
	`reconciliation_progress` text,
	`last_error` text,
	`missing_confirmed_at_ms` integer,
	`missing_confirmed_gen` integer,
	`missing_confirmed_account_id` text,
	`requested_gen` integer DEFAULT 0 NOT NULL,
	`reconciled_gen` integer DEFAULT 0 NOT NULL,
	`lease_token` text,
	`lease_expires_at_ms` integer,
	`reconciled_at_ms` integer,
	`next_attempt_at_ms` integer,
	`attempts` integer DEFAULT 0 NOT NULL,
	`updated_at_ms` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `payment_subscriptions_account_idx` ON `payment_subscriptions` (`account_id`);--> statement-breakpoint
CREATE INDEX `payment_subscriptions_retry_idx` ON `payment_subscriptions` (`next_attempt_at_ms`,`updated_at_ms`) WHERE "payment_subscriptions"."requested_gen" > "payment_subscriptions"."reconciled_gen";--> statement-breakpoint
CREATE INDEX `payment_subscriptions_membership_end_idx` ON `payment_subscriptions` (`member_until_ms`);--> statement-breakpoint
CREATE INDEX `payment_subscriptions_stale_idx` ON `payment_subscriptions` (`reconciled_at_ms`) WHERE "payment_subscriptions"."ended_at_ms" IS NULL AND "payment_subscriptions"."status" NOT IN ('canceled', 'incomplete_expired');--> statement-breakpoint
CREATE TABLE `payment_webhook_events` (
	`event_id` text PRIMARY KEY NOT NULL,
	`event_type` text NOT NULL,
	`subscription_id` text,
	`received_at_ms` integer NOT NULL,
	`processed_at_ms` integer
);
--> statement-breakpoint
CREATE INDEX `payment_webhook_events_subscription_idx` ON `payment_webhook_events` (`subscription_id`);--> statement-breakpoint
CREATE INDEX `payment_webhook_events_received_idx` ON `payment_webhook_events` (`received_at_ms`);