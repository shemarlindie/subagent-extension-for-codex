PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_tasks` (
	`key` integer PRIMARY KEY,
	`id` text NOT NULL UNIQUE,
	`owner` text NOT NULL,
	`status` text NOT NULL,
	`created_at` text NOT NULL,
	`conversation_id` text,
	`repository` text NOT NULL,
	`created_by` text NOT NULL,
	`provider` text NOT NULL,
	`model` text,
	`waiting_reason` text,
	`runtime_ms` integer DEFAULT 0 NOT NULL,
	`cost_usd` real,
	`error` text,
	`error_code` text,
	`visuals` integer,
	`body` text NOT NULL,
	`archived_at` text,
	`archive_cleaned_at` text,
	`pin_position` integer,
	`last_read_event_id` integer DEFAULT 0 NOT NULL,
	`marked_unread` integer DEFAULT false NOT NULL,
	`last_activity_event_id` integer DEFAULT 0 NOT NULL,
	`turn_blocked_on_owner` integer,
	`current_turn` integer DEFAULT 0 NOT NULL,
	`queue_paused` integer DEFAULT false NOT NULL,
	`retry_pending` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_tasks`(`key`, `id`, `owner`, `status`, `created_at`, `conversation_id`, `repository`, `created_by`, `provider`, `model`, `waiting_reason`, `runtime_ms`, `cost_usd`, `error`, `error_code`, `visuals`, `body`, `archived_at`, `archive_cleaned_at`, `pin_position`, `last_read_event_id`, `marked_unread`, `last_activity_event_id`, `turn_blocked_on_owner`, `current_turn`, `queue_paused`, `retry_pending`) SELECT `key`, `id`, `owner`, `status`, `created_at`, `conversation_id`, `repository`, `created_by`, `provider`, `model`, `waiting_reason`, `runtime_ms`, `cost_usd`, `error`, `error_code`, `visuals`, `body`, `archived_at`, `archive_cleaned_at`, `pin_position`, `last_read_event_id`, `marked_unread`, `last_activity_event_id`, `turn_blocked_on_owner`, `current_turn`, `queue_paused`, `retry_pending` FROM `tasks`;--> statement-breakpoint
DROP TABLE `tasks`;--> statement-breakpoint
ALTER TABLE `__new_tasks` RENAME TO `tasks`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `tasks_list` ON `tasks` (`owner`,("archived_at" is not null),(not ("status" = 'completed' and "turn_blocked_on_owner" is not "current_turn" and not "marked_unread" and "last_read_event_id" >= "last_activity_event_id")),`pin_position`,`repository`,`created_at`,`key`,`id`);--> statement-breakpoint
CREATE INDEX `tasks_newest` ON `tasks` (`owner`,("archived_at" is not null),`created_at`,`key`,`id`);--> statement-breakpoint
CREATE INDEX `tasks_pinned` ON `tasks` (`owner`,`pin_position`) WHERE "tasks"."pin_position" is not null;--> statement-breakpoint
CREATE INDEX `tasks_archive_cleanup` ON `tasks` (`archived_at`) WHERE "tasks"."archived_at" is not null and "tasks"."archive_cleaned_at" is null;--> statement-breakpoint
CREATE INDEX `tasks_owner_conversation` ON `tasks` (`owner`,`conversation_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `tasks_status` ON `tasks` (`status`);--> statement-breakpoint
-- Dropping the old `tasks` table removed the triggers that keep `task_search` current.
CREATE TRIGGER `task_search_insert` AFTER INSERT ON `tasks` BEGIN
  INSERT INTO `task_search` (`rowid`, `text`) VALUES (
    new.`key`,
    coalesce(json_extract(new.`body`, '$.title'), '') || ' ' ||
    coalesce(json_extract(new.`body`, '$.description'), '') || ' ' ||
    coalesce(json_extract(new.`body`, '$.worker_profile'), '') || ' ' || new.`id`
  );
END;
--> statement-breakpoint
-- Most saves leave the searched text as it was and skip the index.
CREATE TRIGGER `task_search_update` AFTER UPDATE OF `body` ON `tasks`
WHEN json_extract(old.`body`, '$.title') IS NOT json_extract(new.`body`, '$.title')
  OR json_extract(old.`body`, '$.description') IS NOT json_extract(new.`body`, '$.description')
  OR json_extract(old.`body`, '$.worker_profile') IS NOT json_extract(new.`body`, '$.worker_profile')
BEGIN
  DELETE FROM `task_search` WHERE `rowid` = new.`key`;
  INSERT INTO `task_search` (`rowid`, `text`) VALUES (
    new.`key`,
    coalesce(json_extract(new.`body`, '$.title'), '') || ' ' ||
    coalesce(json_extract(new.`body`, '$.description'), '') || ' ' ||
    coalesce(json_extract(new.`body`, '$.worker_profile'), '') || ' ' || new.`id`
  );
END;
--> statement-breakpoint
CREATE TRIGGER `task_search_delete` AFTER DELETE ON `tasks` BEGIN
  DELETE FROM `task_search` WHERE `rowid` = old.`key`;
END;
