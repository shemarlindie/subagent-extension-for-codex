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
ALTER TABLE `tasks` ADD `created_by` text;--> statement-breakpoint
ALTER TABLE `tasks` ADD `provider` text;--> statement-breakpoint
ALTER TABLE `tasks` ADD `model` text;--> statement-breakpoint
ALTER TABLE `tasks` ADD `waiting_reason` text;--> statement-breakpoint
ALTER TABLE `tasks` ADD `runtime_ms` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `tasks` ADD `cost_usd` real;--> statement-breakpoint
ALTER TABLE `tasks` ADD `error` text;--> statement-breakpoint
ALTER TABLE `tasks` ADD `error_code` text;--> statement-breakpoint
ALTER TABLE `tasks` ADD `visuals` integer;--> statement-breakpoint
CREATE INDEX `task_workspaces_path` ON `task_workspaces` (`path`);--> statement-breakpoint
CREATE INDEX `task_workspaces_branch` ON `task_workspaces` (`branch`);