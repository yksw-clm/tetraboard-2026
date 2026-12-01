CREATE TABLE `deletion_revocation_attempts` (
	`claim_id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`provider` text NOT NULL,
	FOREIGN KEY (`account_id`,`provider`) REFERENCES `deletion_revocations`(`account_id`,`provider`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `deletion_revocation_attempts_credential` ON `deletion_revocation_attempts` (`account_id`,`provider`);--> statement-breakpoint
ALTER TABLE `deleted_accounts` ADD `revocation_claim_id` text;--> statement-breakpoint
ALTER TABLE `deleted_accounts` ADD `revocation_claim_until_ms` integer;--> statement-breakpoint
ALTER TABLE `deletion_revocations` ADD `revocation_confirmed` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `deletion_revocations` ADD `revocation_claim_id` text;--> statement-breakpoint
ALTER TABLE `deletion_revocations` ADD `revocation_claim_until_ms` integer;