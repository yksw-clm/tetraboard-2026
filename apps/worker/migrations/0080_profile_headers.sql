CREATE TABLE `profile_header_operations` (
	`account_id` text NOT NULL,
	`operation_id` text NOT NULL,
	`viewer_ref` text NOT NULL,
	`version` text NOT NULL,
	`expected_version` text,
	`content_hash` text,
	`object_key` text,
	`public_generation` text,
	`state` text NOT NULL,
	`created_at_ms` integer NOT NULL,
	`expires_at_ms` integer NOT NULL,
	`writes_in_flight` integer DEFAULT 0 NOT NULL,
	`write_lease_until_ms` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`account_id`, `operation_id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `profile_header_operation_version` ON `profile_header_operations` (`version`);--> statement-breakpoint
CREATE UNIQUE INDEX `profile_header_object_key` ON `profile_header_operations` (`object_key`);--> statement-breakpoint
CREATE INDEX `profile_header_cleanup` ON `profile_header_operations` (`state`,`expires_at_ms`,`version`);--> statement-breakpoint
CREATE TABLE `profile_header_sweep` (
	`id` integer PRIMARY KEY NOT NULL,
	`after_key` text
);
--> statement-breakpoint
CREATE TABLE `profile_headers` (
	`account_id` text PRIMARY KEY NOT NULL,
	`version` text NOT NULL
);

--> statement-breakpoint
-- A Worker rolled back to the previous version still sees a pending withdrawal.
CREATE TRIGGER profile_header_deletion_completion_boundary
BEFORE UPDATE OF completed_at_ms ON deleted_accounts
WHEN OLD.completed_at_ms IS NULL AND NEW.completed_at_ms IS NOT NULL
  AND EXISTS (SELECT 1 FROM profile_header_operations WHERE account_id=NEW.id)
BEGIN
  SELECT RAISE(IGNORE);
END;
