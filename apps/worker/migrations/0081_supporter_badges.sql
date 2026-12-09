CREATE TABLE `payment_badge_history` (
	`stripe_account_id` text NOT NULL,
	`livemode` integer NOT NULL,
	`subscription_id` text NOT NULL,
	`account_id` text NOT NULL,
	`stripe_customer_id` text NOT NULL,
	`price_id` text NOT NULL,
	`database_id` text NOT NULL,
	`database_opened_at_ms` integer NOT NULL,
	`generation` integer NOT NULL,
	`interval_id` text,
	`start_ms` integer,
	`until_ms` integer,
	`denied_at_ms` integer,
	`grace_json` text NOT NULL,
	PRIMARY KEY(`stripe_account_id`, `livemode`, `subscription_id`)
);
--> statement-breakpoint
CREATE INDEX `payment_badge_history_account` ON `payment_badge_history` (`account_id`);--> statement-breakpoint
CREATE TABLE `payment_badge_periods` (
	`stripe_account_id` text NOT NULL,
	`livemode` integer NOT NULL,
	`subscription_id` text NOT NULL,
	`generation` integer NOT NULL,
	`scan_id` text NOT NULL,
	`correlator` text NOT NULL,
	`start_ms` integer NOT NULL,
	`end_ms` integer NOT NULL,
	`initial` integer NOT NULL,
	PRIMARY KEY(`stripe_account_id`, `livemode`, `subscription_id`, `generation`, `scan_id`, `start_ms`, `end_ms`),
	FOREIGN KEY (`subscription_id`) REFERENCES `payment_subscriptions`(`subscription_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `payment_badge_periods_correlator` ON `payment_badge_periods` (`correlator`);--> statement-breakpoint
CREATE TABLE `payment_badge_rollout` (
	`id` integer PRIMARY KEY NOT NULL,
	`installed_at_ms` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `supporter_badge_visibility` (
	`stripe_account_id` text NOT NULL,
	`livemode` integer NOT NULL,
	`account_id` text NOT NULL,
	`interval_id` text,
	`revision` text NOT NULL,
	`consent_version` text,
	`selected_at_ms` integer,
	`database_id` text NOT NULL,
	`database_opened_at_ms` integer NOT NULL,
	PRIMARY KEY(`stripe_account_id`, `livemode`, `account_id`)
);
--> statement-breakpoint
CREATE INDEX `supporter_badge_visibility_account` ON `supporter_badge_visibility` (`account_id`);
--> statement-breakpoint
INSERT INTO payment_badge_rollout (id, installed_at_ms)
VALUES (1, CAST(unixepoch('subsec') * 1000 AS INTEGER));
--> statement-breakpoint
-- A rolled-back Worker leaves the job pending until the badge data has been removed.
CREATE TRIGGER supporter_badge_deletion_completion_boundary
BEFORE UPDATE OF completed_at_ms ON deleted_accounts
WHEN OLD.completed_at_ms IS NULL AND NEW.completed_at_ms IS NOT NULL
  AND (
    EXISTS (SELECT 1 FROM payment_badge_history WHERE account_id=NEW.id)
    OR EXISTS (SELECT 1 FROM supporter_badge_visibility WHERE account_id=NEW.id)
    OR EXISTS (SELECT 1 FROM payment_badge_periods p WHERE
      p.subscription_id IN (SELECT subscription_id FROM payment_subscriptions WHERE account_id=NEW.id)
      OR p.correlator IN (SELECT correlator FROM payment_accounts WHERE account_id=NEW.id)
      OR EXISTS (SELECT 1 FROM payment_checkout_attempts a WHERE a.account_id=NEW.id
        AND a.stripe_account_id=p.stripe_account_id AND a.livemode=p.livemode AND a.correlator=p.correlator))
  )
BEGIN
  SELECT RAISE(IGNORE);
END;
