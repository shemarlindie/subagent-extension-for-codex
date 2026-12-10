CREATE TABLE `task_sessions` (
	`task_id` text PRIMARY KEY,
	`session_id` text,
	`owner` text,
	`state_ref` text,
	`cost_usd` real,
	`deletion_version` text,
	`folder_trust_pending` integer DEFAULT false NOT NULL,
	CONSTRAINT `fk_task_sessions_task_id_tasks_id_fk` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `task_workspaces` (
	`task_id` text PRIMARY KEY,
	`strategy` text NOT NULL,
	`path` text,
	`branch` text,
	`base_commit` text,
	`no_git` integer DEFAULT false NOT NULL,
	`fallback` text,
	`removed_at` text,
	`branch_deleted_at` text,
	CONSTRAINT `fk_task_workspaces_task_id_tasks_id_fk` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX `task_workspaces_path` ON `task_workspaces` (`path`);--> statement-breakpoint
CREATE INDEX `task_workspaces_branch` ON `task_workspaces` (`branch`);--> statement-breakpoint
-- Hand-written from here. Drizzle adds `created_by` and `provider` as required columns, which SQLite rejects
-- without a default, so the rest fills the new tables from each task's body and then rebuilds `tasks`.
INSERT INTO `task_workspaces` (`task_id`, `strategy`, `path`, `branch`, `base_commit`, `no_git`, `fallback`, `removed_at`, `branch_deleted_at`)
SELECT `id`,
  json_extract(`body`, '$.workspace_strategy'),
  json_extract(`body`, '$.workspace'),
  json_extract(`body`, '$.branch'),
  json_extract(`body`, '$.base_commit'),
  coalesce(json_extract(`body`, '$.no_git'), 0),
  json_extract(`body`, '$.workspace_fallback'),
  CASE WHEN json_extract(`body`, '$.workspace_removed') THEN coalesce(
    (SELECT max(`timestamp`) FROM `events` WHERE `task_id` = `tasks`.`id` AND `type` = 'task.worktree_removed'),
    json_extract(`body`, '$.updated_at')
  ) END,
  CASE WHEN json_extract(`body`, '$.branch_deleted') THEN coalesce(
    (SELECT max(`timestamp`) FROM `events` WHERE `task_id` = `tasks`.`id` AND `type` = 'task.branch_deleted'),
    json_extract(`body`, '$.updated_at')
  ) END
FROM `tasks`;
--> statement-breakpoint
INSERT INTO `task_sessions` (`task_id`, `session_id`, `owner`, `state_ref`, `cost_usd`, `deletion_version`, `folder_trust_pending`)
SELECT `id`,
  json_extract(`body`, '$.session_id'),
  json_extract(`body`, '$.session_owner'),
  json_extract(`body`, '$.session_state_ref'),
  json_extract(`body`, '$.session_cost_usd'),
  json_extract(`body`, '$.session_deletion_version'),
  coalesce(json_extract(`body`, '$.folder_trust_pending'), 0)
FROM `tasks`;
--> statement-breakpoint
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
INSERT INTO `__new_tasks` (`key`, `id`, `owner`, `status`, `created_at`, `conversation_id`, `repository`, `created_by`, `provider`, `model`, `waiting_reason`, `runtime_ms`, `cost_usd`, `error`, `error_code`, `visuals`, `body`, `archived_at`, `archive_cleaned_at`, `pin_position`, `last_read_event_id`, `marked_unread`, `last_activity_event_id`, `turn_blocked_on_owner`, `current_turn`, `queue_paused`, `retry_pending`)
SELECT
  `key`,
  `id`,
  `owner`,
  `status`,
  `created_at`,
  `conversation_id`,
  `repository`,
  json_extract(`body`, '$.created_by'),
  json_extract(`body`, '$.provider'),
  json_extract(`body`, '$.model'),
  json_extract(`body`, '$.waiting_reason'),
  coalesce(json_extract(`body`, '$.runtime_ms'), 0),
  json_extract(`body`, '$.cost_usd'),
  json_extract(`body`, '$.error'),
  json_extract(`body`, '$.error_code'),
  json_extract(`body`, '$.visuals'),
  json_remove(
    `body`, '$.created_by', '$.provider', '$.model', '$.waiting_reason', '$.runtime_ms', '$.cost_usd',
    '$.error', '$.error_code', '$.visuals', '$.workspace_strategy', '$.workspace', '$.branch', '$.base_commit',
    '$.no_git', '$.workspace_fallback', '$.workspace_removed', '$.branch_deleted', '$.session_id',
    '$.session_owner', '$.session_state_ref', '$.session_cost_usd', '$.session_deletion_version',
    '$.folder_trust_pending'
  ),
  `archived_at`,
  `archive_cleaned_at`,
  `pin_position`,
  `last_read_event_id`,
  `marked_unread`,
  `last_activity_event_id`,
  `turn_blocked_on_owner`,
  `current_turn`,
  `queue_paused`,
  `retry_pending`
FROM `tasks`;
--> statement-breakpoint
DROP TABLE `tasks`;--> statement-breakpoint
ALTER TABLE `__new_tasks` RENAME TO `tasks`;--> statement-breakpoint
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
