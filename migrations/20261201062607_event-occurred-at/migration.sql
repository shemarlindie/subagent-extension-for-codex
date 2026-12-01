ALTER TABLE `events` ADD `occurred_at` text;--> statement-breakpoint
CREATE INDEX `events_task_occurred` ON `events` (`task_id`,coalesce("occurred_at", "timestamp"),`id`);