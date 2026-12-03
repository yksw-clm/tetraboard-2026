CREATE TABLE `payment_cancellation_renewals` (
	`request_id` text NOT NULL,
	`invoice_id` text NOT NULL,
	`finalized_at_ms` integer,
	`paid_at_ms` integer,
	`recorded_at_ms` integer NOT NULL,
	PRIMARY KEY(`request_id`, `invoice_id`)
);
--> statement-breakpoint
CREATE TABLE `payment_cancellation_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`correlator` text NOT NULL,
	`stripe_account_id` text NOT NULL,
	`livemode` integer NOT NULL,
	`origin` text NOT NULL,
	`price_id` text NOT NULL,
	`customer_id` text NOT NULL,
	`subscription_id` text NOT NULL,
	`accepted_at_ms` integer NOT NULL,
	`first_sent_at_ms` integer,
	`first_reflected_at_ms` integer,
	`status` text DEFAULT 'pending' NOT NULL,
	`confirmed_at_ms` integer,
	`renewal_scan_after` text,
	`renewal_checked_at_ms` integer,
	`renewal_gen` integer DEFAULT 0 NOT NULL,
	`next_attempt_at_ms` integer DEFAULT 0 NOT NULL,
	`lease` text,
	`lease_until_ms` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `payment_cancellation_subscription` ON `payment_cancellation_requests` (`stripe_account_id`,`livemode`,`subscription_id`);--> statement-breakpoint
CREATE INDEX `payment_cancel_account` ON `payment_cancellation_requests` (`account_id`);--> statement-breakpoint
CREATE INDEX `payment_cancel_due` ON `payment_cancellation_requests` (`next_attempt_at_ms`) WHERE "payment_cancellation_requests"."status"='pending';--> statement-breakpoint
CREATE TABLE `payment_checkout_attempts` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`correlator` text NOT NULL,
	`confirmation_hash` text NOT NULL,
	`offer_version` text NOT NULL,
	`transfer_version` text,
	`accepted_at_ms` integer NOT NULL,
	`origin` text NOT NULL,
	`stripe_account_id` text NOT NULL,
	`livemode` integer NOT NULL,
	`price_id` text NOT NULL,
	`customer_id` text,
	`params_json` text NOT NULL,
	`expires_at_ms` integer NOT NULL,
	`send_before_ms` integer NOT NULL,
	`first_sent_at_ms` integer,
	`holds_slot` integer DEFAULT 1 NOT NULL,
	`state` text DEFAULT 'reserved' NOT NULL,
	`scan_after` text,
	`scan_until` integer,
	`next_attempt_at_ms` integer DEFAULT 0 NOT NULL,
	`lease` text,
	`lease_until_ms` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `payment_checkout_attempts_confirmation_hash_unique` ON `payment_checkout_attempts` (`confirmation_hash`);--> statement-breakpoint
CREATE UNIQUE INDEX `payment_checkout_account_slot` ON `payment_checkout_attempts` (`account_id`) WHERE "payment_checkout_attempts"."holds_slot"=1;--> statement-breakpoint
CREATE INDEX `payment_checkout_by_account` ON `payment_checkout_attempts` (`account_id`,`id`);--> statement-breakpoint
CREATE INDEX `payment_checkout_by_correlator` ON `payment_checkout_attempts` (`correlator`);--> statement-breakpoint
CREATE INDEX `payment_checkout_due` ON `payment_checkout_attempts` (`next_attempt_at_ms`) WHERE "payment_checkout_attempts"."holds_slot"=1;--> statement-breakpoint
CREATE TABLE `payment_checkout_confirmations` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`session_id` text NOT NULL,
	`offer_version` text NOT NULL,
	`attempt_id` text,
	`expires_at_ms` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `payment_checkout_confirmation_expiry` ON `payment_checkout_confirmations` (`expires_at_ms`);--> statement-breakpoint
CREATE TABLE `payment_checkout_recovery` (
	`id` integer PRIMARY KEY NOT NULL,
	`stripe_account_id` text NOT NULL,
	`livemode` integer NOT NULL,
	`upper_bound` integer NOT NULL,
	`lower_bound` integer DEFAULT 0 NOT NULL,
	`cursor` text,
	`expire_open` integer NOT NULL,
	`phase` text DEFAULT 'stripe' NOT NULL,
	`purpose` text DEFAULT 'restore' NOT NULL,
	`completed_at_ms` integer
);
--> statement-breakpoint
CREATE TABLE `payment_checkout_sessions` (
	`session_id` text PRIMARY KEY NOT NULL,
	`attempt_id` text,
	`account_id` text,
	`correlator` text,
	`stripe_account_id` text NOT NULL,
	`livemode` integer NOT NULL,
	`customer_id` text,
	`subscription_id` text,
	`price_id` text,
	`status` text,
	`terms_consent` text,
	`expires_at_ms` integer,
	`verified` integer DEFAULT 0 NOT NULL,
	`requested_gen` integer DEFAULT 1 NOT NULL,
	`reconciled_gen` integer DEFAULT 0 NOT NULL,
	`checked_at_ms` integer,
	`next_attempt_at_ms` integer DEFAULT 0 NOT NULL,
	`issue` text,
	`owner_scan_after` text
);
--> statement-breakpoint
CREATE INDEX `payment_checkout_sessions_attempt` ON `payment_checkout_sessions` (`attempt_id`);--> statement-breakpoint
CREATE INDEX `payment_checkout_sessions_account` ON `payment_checkout_sessions` (`account_id`);--> statement-breakpoint
CREATE INDEX `payment_checkout_sessions_customer` ON `payment_checkout_sessions` (`customer_id`);--> statement-breakpoint
CREATE INDEX `payment_checkout_sessions_subscription` ON `payment_checkout_sessions` (`subscription_id`);--> statement-breakpoint
CREATE INDEX `payment_checkout_sessions_due` ON `payment_checkout_sessions` (`next_attempt_at_ms`) WHERE "payment_checkout_sessions"."requested_gen">"payment_checkout_sessions"."reconciled_gen";--> statement-breakpoint
CREATE TABLE `payment_deletion_handoff` (
	`account_id` text PRIMARY KEY NOT NULL,
	`requested_at_ms` integer NOT NULL,
	`updated_at_ms` integer NOT NULL,
	`requested_gen` integer DEFAULT 1 NOT NULL,
	`completed_gen` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `payment_operation_dispatches` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`operation_id` text NOT NULL,
	`allowed_at_ms` integer NOT NULL,
	`completed_at_ms` integer,
	`result` text,
	`external_id` text
);
--> statement-breakpoint
CREATE INDEX `payment_dispatch_operation` ON `payment_operation_dispatches` (`kind`,`operation_id`);--> statement-breakpoint
ALTER TABLE `payment_webhook_events` ADD `checkout_session_id` text;--> statement-breakpoint
CREATE INDEX `payment_webhook_events_checkout_idx` ON `payment_webhook_events` (`checkout_session_id`);