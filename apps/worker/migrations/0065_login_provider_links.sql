-- 重複件数は事前点検にも使用します。一意索引の作成に失敗した場合はデータを修復せず停止します。
SELECT providerId, COUNT(*) AS duplicate_groups, SUM(credential_count - 1) AS extra_credentials
FROM (
  SELECT providerId, COUNT(*) AS credential_count FROM account
  WHERE providerId IN ('google', 'discord')
  GROUP BY userId, providerId HAVING COUNT(*) > 1
)
GROUP BY providerId;
--> statement-breakpoint
CREATE UNIQUE INDEX `account_user_login_provider_idx` ON `account` (`userId`,`providerId`) WHERE "providerId" = 'google' OR "providerId" = 'discord';
--> statement-breakpoint
CREATE TABLE `deletion_revocations` (
	`account_id` text NOT NULL,
	`provider` text NOT NULL,
	`token` text NOT NULL,
	PRIMARY KEY(`account_id`, `provider`),
	FOREIGN KEY (`account_id`) REFERENCES `deleted_accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `login_provider_links` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`session_id` text NOT NULL,
	`source_id` text NOT NULL,
	`source_provider` text NOT NULL,
	`source_subject` text NOT NULL,
	`target_provider` text NOT NULL,
	`stage` text NOT NULL,
	`expires_at_ms` integer NOT NULL,
	`binding_hash` text NOT NULL,
	`state_hash` text,
	`code_verifier` text,
	`nonce` text,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`session_id`) REFERENCES `session`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `login_provider_links_state_idx` ON `login_provider_links` (`state_hash`);--> statement-breakpoint
CREATE INDEX `login_provider_links_session_idx` ON `login_provider_links` (`session_id`);--> statement-breakpoint
CREATE INDEX `login_provider_links_user_idx` ON `login_provider_links` (`user_id`);--> statement-breakpoint
CREATE INDEX `login_provider_links_expiry_idx` ON `login_provider_links` (`expires_at_ms`);--> statement-breakpoint
ALTER TABLE `account` ADD `addedLoginProvider` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `session` ADD `loginProvider` text;
