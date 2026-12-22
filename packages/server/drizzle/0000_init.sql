CREATE TABLE `app_settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `parser_vacancies` (
	`parser_id` integer NOT NULL,
	`vacancy_id` text NOT NULL,
	`status` text DEFAULT 'new' NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`status_changed_at` text,
	`is_seen` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL,
	PRIMARY KEY(`parser_id`, `vacancy_id`),
	FOREIGN KEY (`parser_id`) REFERENCES `parsers`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`vacancy_id`) REFERENCES `vacancies`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_parser_vacancies_parser_created` ON `parser_vacancies` (`parser_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_parser_vacancies_parser_status` ON `parser_vacancies` (`parser_id`,`status`);--> statement-breakpoint
CREATE TABLE `parsers` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`slug` text NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`host` text DEFAULT 'krasnodar.hh.ru' NOT NULL,
	`text` text NOT NULL,
	`extra_params` text NOT NULL,
	`exclude_words` text NOT NULL,
	`employer_blacklist` text NOT NULL,
	`max_pages` integer DEFAULT 3 NOT NULL,
	`initial_days` integer DEFAULT 7 NOT NULL,
	`last_run_at` text,
	`last_success_at` text,
	`blocked_until` text,
	`block_count` integer DEFAULT 0 NOT NULL,
	`last_status` text,
	`last_error` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `parsers_slug_unique` ON `parsers` (`slug`);--> statement-breakpoint
CREATE TABLE `runs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`parser_id` integer NOT NULL,
	`started_at` text NOT NULL,
	`duration_ms` integer DEFAULT 0 NOT NULL,
	`found` integer DEFAULT 0 NOT NULL,
	`new_count` integer DEFAULT 0 NOT NULL,
	`error_count` integer DEFAULT 0 NOT NULL,
	`status` text NOT NULL,
	`error_text` text,
	FOREIGN KEY (`parser_id`) REFERENCES `parsers`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_runs_parser_started` ON `runs` (`parser_id`,`started_at`);--> statement-breakpoint
CREATE TABLE `slug_redirects` (
	`slug` text PRIMARY KEY NOT NULL,
	`parser_id` integer NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`parser_id`) REFERENCES `parsers`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `vacancies` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`company` text NOT NULL,
	`url` text NOT NULL,
	`city` text,
	`experience` text,
	`remote` integer DEFAULT false NOT NULL,
	`salary_text` text,
	`first_seen_at` text NOT NULL,
	`updated_at` text NOT NULL
);
