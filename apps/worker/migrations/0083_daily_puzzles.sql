CREATE TABLE `daily_puzzle_results` (
	`account_id` text NOT NULL,
	`number` integer NOT NULL,
	`game` text NOT NULL,
	`result` text NOT NULL,
	`finished_at_ms` integer NOT NULL,
	`on_day` integer NOT NULL,
	PRIMARY KEY(`account_id`, `number`, `game`),
	FOREIGN KEY (`account_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `daily_puzzles` (
	`number` integer NOT NULL,
	`date` text NOT NULL,
	`game` text NOT NULL,
	`puzzle_json` text NOT NULL,
	`puzzle_key` text NOT NULL,
	`created_at_ms` integer NOT NULL,
	PRIMARY KEY(`number`, `game`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `daily_puzzles_date_game_unique` ON `daily_puzzles` (`date`,`game`);--> statement-breakpoint
CREATE INDEX `daily_puzzles_date` ON `daily_puzzles` (`date`);