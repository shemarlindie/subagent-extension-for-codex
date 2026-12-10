PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_tasks` (
	`key` integer PRIMARY KEY,
	`id` text NOT NULL UNIQUE,
	`owner` text NOT NULL,
	`status` text NOT NULL,
	`created_at` text NOT NULL,
	`conversation_id` text,
	`repository` text NOT NULL,
	`body` text NOT NULL,
	`archived_at` text,
	`archive_cleaned_at` text,
	`pin_position` integer,
	`last_read_event_id` integer DEFAULT 0 NOT NULL,
	`marked_unread` integer DEFAULT false NOT NULL,
	`last_activity_event_id` integer DEFAULT 0 NOT NULL,
	`turn_blocked_on_owner` integer
);
--> statement-breakpoint
INSERT INTO `__new_tasks`(`key`, `id`, `owner`, `status`, `created_at`, `conversation_id`, `repository`, `body`) SELECT `rowid`, `id`, `owner`, `status`, `created_at`, `conversation_id`, `repository`, `body` FROM `tasks`;--> statement-breakpoint
DROP TABLE `tasks`;--> statement-breakpoint
ALTER TABLE `__new_tasks` RENAME TO `tasks`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
DROP INDEX IF EXISTS `tasks_owner_newest`;--> statement-breakpoint
DROP INDEX IF EXISTS `tasks_owner_attention`;--> statement-breakpoint
CREATE INDEX `tasks_list` ON `tasks` (`owner`,("archived_at" is not null),(not ("status" = 'completed' and "turn_blocked_on_owner" is not json_extract("body", '$.turn') and not "marked_unread" and "last_read_event_id" >= "last_activity_event_id")),`pin_position`,`repository`,`created_at`,`key`,`id`);--> statement-breakpoint
CREATE INDEX `tasks_newest` ON `tasks` (`owner`,("archived_at" is not null),`created_at`,`key`,`id`);--> statement-breakpoint
CREATE INDEX `tasks_pinned` ON `tasks` (`owner`,`pin_position`) WHERE "tasks"."pin_position" is not null;--> statement-breakpoint
CREATE INDEX `tasks_archive_cleanup` ON `tasks` (`archived_at`) WHERE "tasks"."archived_at" is not null and "tasks"."archive_cleaned_at" is null;--> statement-breakpoint
CREATE INDEX `tasks_owner_conversation` ON `tasks` (`owner`,`conversation_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `tasks_status` ON `tasks` (`status`);