CREATE TABLE `deletion_provider_authorizations` (
	`id` text PRIMARY KEY NOT NULL,
	`challenge_id` text NOT NULL,
	`flow_id` text NOT NULL,
	`session_id` text NOT NULL,
	`credential_id` text NOT NULL,
	`provider` text NOT NULL,
	`subject` text NOT NULL,
	`state_hash` text,
	`code_verifier` text,
	`nonce` text,
	`expires_at_ms` integer NOT NULL,
	FOREIGN KEY (`challenge_id`) REFERENCES `deletion_challenges`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`flow_id`) REFERENCES `deletion_flows`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `deletion_provider_authorization_challenge` ON `deletion_provider_authorizations` (`challenge_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `deletion_provider_authorization_state` ON `deletion_provider_authorizations` (`state_hash`);--> statement-breakpoint
CREATE INDEX `deletion_provider_authorization_flow` ON `deletion_provider_authorizations` (`flow_id`);--> statement-breakpoint
CREATE INDEX `deletion_provider_authorization_expiry` ON `deletion_provider_authorizations` (`expires_at_ms`);--> statement-breakpoint
CREATE TABLE `deletion_provider_holds` (
	`account_id` text NOT NULL,
	`provider` text NOT NULL,
	`subject_hash` text NOT NULL,
	PRIMARY KEY(`provider`, `subject_hash`),
	FOREIGN KEY (`account_id`) REFERENCES `deleted_accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `deletion_provider_holds_account` ON `deletion_provider_holds` (`account_id`);--> statement-breakpoint
ALTER TABLE `deletion_revocations` ADD `require_success` integer DEFAULT 0 NOT NULL;