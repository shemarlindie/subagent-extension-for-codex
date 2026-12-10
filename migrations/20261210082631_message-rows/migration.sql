CREATE TABLE `task_input_requests` (
	`id` text PRIMARY KEY,
	`task_id` text NOT NULL,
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
	CONSTRAINT `fk_task_input_requests_task_id_tasks_id_fk` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE `task_messages` RENAME COLUMN `seq` TO `position`;--> statement-breakpoint
ALTER TABLE `task_messages` ADD `state` text DEFAULT 'delivered' NOT NULL;--> statement-breakpoint
ALTER TABLE `task_messages` ADD `delivery` text;--> statement-breakpoint
ALTER TABLE `task_messages` ADD `turn` integer;--> statement-breakpoint
ALTER TABLE `task_messages` ADD `recorded` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `task_messages` ADD `submission` text;--> statement-breakpoint
ALTER TABLE `task_messages` ADD `resend` integer;--> statement-breakpoint
ALTER TABLE `task_messages` ADD `submission_id` text;--> statement-breakpoint
ALTER TABLE `task_messages` ADD `attachment_titles` text;--> statement-breakpoint
ALTER TABLE `task_messages` ADD `request_id` text;--> statement-breakpoint
ALTER TABLE `task_messages` ADD `fingerprint` text;--> statement-breakpoint
ALTER TABLE `task_messages` ADD `accepted_as` text;--> statement-breakpoint
ALTER TABLE `tasks` ADD `queue_paused` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `tasks` ADD `retry_pending` integer DEFAULT false NOT NULL;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_task_messages` (
	`task_id` text NOT NULL,
	`message_id` text NOT NULL,
	`state` text DEFAULT 'delivered' NOT NULL,
	`position` integer NOT NULL,
	`message` text NOT NULL,
	`sender` text NOT NULL,
	`delivery` text,
	`turn` integer,
	`recorded` integer DEFAULT false NOT NULL,
	`submission` text,
	`resend` integer,
	`submission_id` text,
	`attachment_titles` text,
	`request_id` text,
	`fingerprint` text,
	`accepted_as` text,
	CONSTRAINT `task_messages_pk` PRIMARY KEY(`task_id`, `message_id`),
	CONSTRAINT `fk_task_messages_task_id_tasks_id_fk` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
INSERT INTO `__new_task_messages`(`task_id`, `position`, `message_id`, `message`, `sender`) SELECT `task_id`, `position`, `message_id`, `message`, `sender` FROM `task_messages`;--> statement-breakpoint
DROP TABLE `task_messages`;--> statement-breakpoint
ALTER TABLE `__new_task_messages` RENAME TO `task_messages`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `task_messages_state` ON `task_messages` (`task_id`,`state`,`position`);--> statement-breakpoint
CREATE INDEX `task_messages_waiting` ON `task_messages` (`task_id`) WHERE "task_messages"."state" in ('queued', 'steering');--> statement-breakpoint
CREATE UNIQUE INDEX `task_messages_request` ON `task_messages` (`task_id`,`sender`,`request_id`) WHERE "task_messages"."request_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `task_input_requests_open` ON `task_input_requests` (`task_id`) WHERE "task_input_requests"."status" = 'open';--> statement-breakpoint
CREATE INDEX `task_input_requests_task` ON `task_input_requests` (`task_id`);