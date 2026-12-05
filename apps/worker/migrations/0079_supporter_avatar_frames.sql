CREATE TABLE `supporter_avatar_frames` (
	`account_id` text PRIMARY KEY NOT NULL,
	`enabled` integer NOT NULL,
	`updated_at_ms` integer NOT NULL,
	CONSTRAINT "supporter_avatar_frames_enabled" CHECK(enabled IN (0, 1))
);
