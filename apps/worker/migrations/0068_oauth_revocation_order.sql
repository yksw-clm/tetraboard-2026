CREATE TABLE `deletion_provider_releases` (
	`provider` text NOT NULL,
	`subject_hash` text NOT NULL,
	`released_at_ms` integer NOT NULL,
	PRIMARY KEY(`provider`, `subject_hash`)
);
--> statement-breakpoint
CREATE INDEX `deletion_provider_releases_time_idx` ON `deletion_provider_releases` (`released_at_ms`);--> statement-breakpoint
ALTER TABLE `login_provider_links` ADD `started_at_ms` integer;