-- Each copy below looks up the task's key from its id, which the renamed column still holds.
ALTER TABLE `task_attachments` RENAME COLUMN `task_id` TO `task_key`;--> statement-breakpoint
ALTER TABLE `file_changes` RENAME COLUMN `task_id` TO `task_key`;--> statement-breakpoint
ALTER TABLE `events` RENAME COLUMN `task_id` TO `task_key`;--> statement-breakpoint
ALTER TABLE `task_pending_updates` RENAME COLUMN `task_id` TO `task_key`;--> statement-breakpoint
ALTER TABLE `task_input_requests` RENAME COLUMN `task_id` TO `task_key`;--> statement-breakpoint
ALTER TABLE `task_messages` RENAME COLUMN `task_id` TO `task_key`;--> statement-breakpoint
ALTER TABLE `task_sessions` RENAME COLUMN `task_id` TO `task_key`;--> statement-breakpoint
ALTER TABLE `task_turns` RENAME COLUMN `task_id` TO `task_key`;--> statement-breakpoint
ALTER TABLE `task_workspaces` RENAME COLUMN `task_id` TO `task_key`;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_task_attachments` (
	`task_key` integer NOT NULL,
	`message_id` text NOT NULL,
	`position` integer NOT NULL,
	`title` text NOT NULL,
	`summary` text NOT NULL,
	`format` text NOT NULL,
	`path` text,
	`source` text NOT NULL,
	`file` text NOT NULL,
	`bytes` integer,
	`mime_type` text,
	`chars` integer NOT NULL,
	`lines` integer NOT NULL,
	`files` integer,
	`additions` integer,
	`deletions` integer,
	`paths` text,
	`start_line` integer,
	`end_line` integer,
	CONSTRAINT `task_attachments_pk` PRIMARY KEY(`task_key`, `message_id`, `position`),
	CONSTRAINT `fk_task_attachments_task_key_tasks_key_fk` FOREIGN KEY (`task_key`) REFERENCES `tasks`(`key`) ON DELETE CASCADE
);
--> statement-breakpoint
INSERT INTO `__new_task_attachments`(`task_key`, `message_id`, `position`, `title`, `summary`, `format`, `path`, `source`, `file`, `bytes`, `mime_type`, `chars`, `lines`, `files`, `additions`, `deletions`, `paths`, `start_line`, `end_line`) SELECT (SELECT `key` FROM `tasks` WHERE `tasks`.`id` = `task_key`), `message_id`, `position`, `title`, `summary`, `format`, `path`, `source`, `file`, `bytes`, `mime_type`, `chars`, `lines`, `files`, `additions`, `deletions`, `paths`, `start_line`, `end_line` FROM `task_attachments`;--> statement-breakpoint
DROP TABLE `task_attachments`;--> statement-breakpoint
ALTER TABLE `__new_task_attachments` RENAME TO `task_attachments`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_file_changes` (
	`task_key` integer NOT NULL,
	`scope` text NOT NULL,
	`path` text NOT NULL,
	`hunks` text NOT NULL,
	`created` integer NOT NULL,
	`deleted` integer NOT NULL,
	`source` text NOT NULL,
	`incomplete` integer NOT NULL,
	CONSTRAINT `file_changes_pk` PRIMARY KEY(`task_key`, `scope`, `path`),
	CONSTRAINT `fk_file_changes_task_key_tasks_key_fk` FOREIGN KEY (`task_key`) REFERENCES `tasks`(`key`) ON DELETE CASCADE
);
--> statement-breakpoint
INSERT INTO `__new_file_changes`(`task_key`, `scope`, `path`, `hunks`, `created`, `deleted`, `source`, `incomplete`) SELECT (SELECT `key` FROM `tasks` WHERE `tasks`.`id` = `task_key`), `scope`, `path`, `hunks`, `created`, `deleted`, `source`, `incomplete` FROM `file_changes`;--> statement-breakpoint
DROP TABLE `file_changes`;--> statement-breakpoint
ALTER TABLE `__new_file_changes` RENAME TO `file_changes`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`task_key` integer NOT NULL,
	`type` text NOT NULL,
	`timestamp` text NOT NULL,
	`occurred_at` text,
	`data` text NOT NULL,
	`response_ref` text,
	`original_response` text,
	`chat` integer DEFAULT false NOT NULL,
	CONSTRAINT `fk_events_task_key_tasks_key_fk` FOREIGN KEY (`task_key`) REFERENCES `tasks`(`key`) ON DELETE CASCADE
);
--> statement-breakpoint
INSERT INTO `__new_events`(`id`, `task_key`, `type`, `timestamp`, `occurred_at`, `data`, `response_ref`, `original_response`, `chat`) SELECT `id`, (SELECT `key` FROM `tasks` WHERE `tasks`.`id` = `task_key`), `type`, `timestamp`, `occurred_at`, `data`, `response_ref`, `original_response`, `chat` FROM `events`;--> statement-breakpoint
-- Keeps the ids of deleted events from being used again.
UPDATE `sqlite_sequence` SET `seq` = (SELECT `seq` FROM `sqlite_sequence` WHERE `name` = 'events') WHERE `name` = '__new_events';--> statement-breakpoint
DROP TABLE `events`;--> statement-breakpoint
ALTER TABLE `__new_events` RENAME TO `events`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_task_pending_updates` (
	`event_id` integer PRIMARY KEY,
	`task_key` integer NOT NULL,
	`request_id` text,
	CONSTRAINT `fk_task_pending_updates_event_id_events_id_fk` FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_task_pending_updates_task_key_tasks_key_fk` FOREIGN KEY (`task_key`) REFERENCES `tasks`(`key`) ON DELETE CASCADE
);
--> statement-breakpoint
INSERT INTO `__new_task_pending_updates`(`event_id`, `task_key`, `request_id`) SELECT `event_id`, (SELECT `key` FROM `tasks` WHERE `tasks`.`id` = `task_key`), `request_id` FROM `task_pending_updates`;--> statement-breakpoint
DROP TABLE `task_pending_updates`;--> statement-breakpoint
ALTER TABLE `__new_task_pending_updates` RENAME TO `task_pending_updates`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_task_input_requests` (
	`id` text PRIMARY KEY,
	`task_key` integer NOT NULL,
	`turn` integer NOT NULL,
	`kind` text NOT NULL,
	`tool` text NOT NULL,
	`input` text NOT NULL,
	`presentation` text,
	`required_decider` text,
	`status` text DEFAULT 'open' NOT NULL,
	`response` text,
	`decided_by` text,
	`decided_at` text,
	CONSTRAINT `fk_task_input_requests_task_key_tasks_key_fk` FOREIGN KEY (`task_key`) REFERENCES `tasks`(`key`) ON DELETE CASCADE
);
--> statement-breakpoint
INSERT INTO `__new_task_input_requests`(`id`, `task_key`, `turn`, `kind`, `tool`, `input`, `presentation`, `required_decider`, `status`, `response`, `decided_by`, `decided_at`) SELECT `id`, (SELECT `key` FROM `tasks` WHERE `tasks`.`id` = `task_key`), `turn`, `kind`, `tool`, `input`, `presentation`, `required_decider`, `status`, `response`, `decided_by`, `decided_at` FROM `task_input_requests`;--> statement-breakpoint
DROP TABLE `task_input_requests`;--> statement-breakpoint
ALTER TABLE `__new_task_input_requests` RENAME TO `task_input_requests`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_task_messages` (
	`task_key` integer NOT NULL,
	`message_id` text NOT NULL,
	`state` text DEFAULT 'delivered' NOT NULL,
	`position` integer NOT NULL,
	`message` text NOT NULL,
	`sender` text NOT NULL,
	`turn` integer,
	`delivery` text,
	`recorded` integer DEFAULT false NOT NULL,
	`submission` text,
	`resend` integer,
	`submission_id` text,
	`attachment_titles` text,
	`request_id` text,
	`fingerprint` text,
	`accepted_as` text,
	CONSTRAINT `task_messages_pk` PRIMARY KEY(`task_key`, `message_id`),
	CONSTRAINT `fk_task_messages_task_key_tasks_key_fk` FOREIGN KEY (`task_key`) REFERENCES `tasks`(`key`) ON DELETE CASCADE
);
--> statement-breakpoint
INSERT INTO `__new_task_messages`(`task_key`, `message_id`, `state`, `position`, `message`, `sender`, `turn`, `delivery`, `recorded`, `submission`, `resend`, `submission_id`, `attachment_titles`, `request_id`, `fingerprint`, `accepted_as`) SELECT (SELECT `key` FROM `tasks` WHERE `tasks`.`id` = `task_key`), `message_id`, `state`, `position`, `message`, `sender`, `turn`, `delivery`, `recorded`, `submission`, `resend`, `submission_id`, `attachment_titles`, `request_id`, `fingerprint`, `accepted_as` FROM `task_messages`;--> statement-breakpoint
DROP TABLE `task_messages`;--> statement-breakpoint
ALTER TABLE `__new_task_messages` RENAME TO `task_messages`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_task_sessions` (
	`task_key` integer PRIMARY KEY,
	`session_id` text,
	`owner` text,
	`state_ref` text,
	`cost_usd` real,
	`deletion_version` text,
	`folder_trust_pending` integer DEFAULT false NOT NULL,
	CONSTRAINT `fk_task_sessions_task_key_tasks_key_fk` FOREIGN KEY (`task_key`) REFERENCES `tasks`(`key`) ON DELETE CASCADE
);
--> statement-breakpoint
INSERT INTO `__new_task_sessions`(`task_key`, `session_id`, `owner`, `state_ref`, `cost_usd`, `deletion_version`, `folder_trust_pending`) SELECT (SELECT `key` FROM `tasks` WHERE `tasks`.`id` = `task_key`), `session_id`, `owner`, `state_ref`, `cost_usd`, `deletion_version`, `folder_trust_pending` FROM `task_sessions`;--> statement-breakpoint
DROP TABLE `task_sessions`;--> statement-breakpoint
ALTER TABLE `__new_task_sessions` RENAME TO `task_sessions`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_task_turns` (
	`task_key` integer NOT NULL,
	`turn` integer NOT NULL,
	`started_at` text,
	`plan` text,
	`root_finished_at` text,
	`budget_raised_cost` integer DEFAULT false NOT NULL,
	`budget_raised_runtime` integer DEFAULT false NOT NULL,
	`ended_event_id` integer,
	`ended_at` text,
	`outcome` text,
	`runtime_ms` integer,
	`cost_usd` real,
	`error` text,
	`error_code` text,
	CONSTRAINT `task_turns_pk` PRIMARY KEY(`task_key`, `turn`),
	CONSTRAINT `fk_task_turns_task_key_tasks_key_fk` FOREIGN KEY (`task_key`) REFERENCES `tasks`(`key`) ON DELETE CASCADE
);
--> statement-breakpoint
INSERT INTO `__new_task_turns`(`task_key`, `turn`, `started_at`, `plan`, `root_finished_at`, `budget_raised_cost`, `budget_raised_runtime`, `ended_event_id`, `ended_at`, `outcome`, `runtime_ms`, `cost_usd`, `error`, `error_code`) SELECT (SELECT `key` FROM `tasks` WHERE `tasks`.`id` = `task_key`), `turn`, `started_at`, `plan`, `root_finished_at`, `budget_raised_cost`, `budget_raised_runtime`, `ended_event_id`, `ended_at`, `outcome`, `runtime_ms`, `cost_usd`, `error`, `error_code` FROM `task_turns`;--> statement-breakpoint
DROP TABLE `task_turns`;--> statement-breakpoint
ALTER TABLE `__new_task_turns` RENAME TO `task_turns`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_task_workspaces` (
	`task_key` integer PRIMARY KEY,
	`strategy` text NOT NULL,
	`path` text,
	`branch` text,
	`base_commit` text,
	`no_git` integer DEFAULT false NOT NULL,
	`fallback` text,
	`removed_at` text,
	`branch_deleted_at` text,
	CONSTRAINT `fk_task_workspaces_task_key_tasks_key_fk` FOREIGN KEY (`task_key`) REFERENCES `tasks`(`key`) ON DELETE CASCADE
);
--> statement-breakpoint
INSERT INTO `__new_task_workspaces`(`task_key`, `strategy`, `path`, `branch`, `base_commit`, `no_git`, `fallback`, `removed_at`, `branch_deleted_at`) SELECT (SELECT `key` FROM `tasks` WHERE `tasks`.`id` = `task_key`), `strategy`, `path`, `branch`, `base_commit`, `no_git`, `fallback`, `removed_at`, `branch_deleted_at` FROM `task_workspaces`;--> statement-breakpoint
DROP TABLE `task_workspaces`;--> statement-breakpoint
ALTER TABLE `__new_task_workspaces` RENAME TO `task_workspaces`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `events_task` ON `events` (`task_key`,`id`);--> statement-breakpoint
CREATE INDEX `events_task_service_turn` ON `events` (`task_key`,case when json_valid(data) then json_extract(data, '$.service_turn') end,`id`) WHERE case when json_valid(data) then json_extract(data, '$.service_turn') end is not null;--> statement-breakpoint
CREATE INDEX `events_task_type` ON `events` (`task_key`,`type`,`id`);--> statement-breakpoint
CREATE INDEX `events_task_chat` ON `events` (`task_key`,`chat`,`id`);--> statement-breakpoint
CREATE INDEX `events_task_occurred` ON `events` (`task_key`,coalesce("occurred_at", "timestamp"),`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `events_response` ON `events` (`response_ref`);--> statement-breakpoint
CREATE INDEX `task_pending_updates_request` ON `task_pending_updates` (`task_key`,`request_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `task_input_requests_open` ON `task_input_requests` (`task_key`) WHERE "task_input_requests"."status" = 'open';--> statement-breakpoint
CREATE INDEX `task_input_requests_task` ON `task_input_requests` (`task_key`);--> statement-breakpoint
CREATE INDEX `task_messages_state` ON `task_messages` (`task_key`,`state`,`position`);--> statement-breakpoint
CREATE INDEX `task_messages_waiting` ON `task_messages` (`task_key`) WHERE "task_messages"."state" in ('queued', 'steering');--> statement-breakpoint
CREATE UNIQUE INDEX `task_messages_request` ON `task_messages` (`task_key`,`sender`,`request_id`) WHERE "task_messages"."request_id" is not null;--> statement-breakpoint
CREATE INDEX `task_workspaces_path` ON `task_workspaces` (`path`);--> statement-breakpoint
CREATE INDEX `task_workspaces_branch` ON `task_workspaces` (`branch`);