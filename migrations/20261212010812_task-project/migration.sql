ALTER TABLE `tasks` ADD `project` text;--> statement-breakpoint
DROP INDEX IF EXISTS `tasks_list`;--> statement-breakpoint
CREATE INDEX `tasks_unresolved` ON `tasks` (`repository`) WHERE "tasks"."project" is null;--> statement-breakpoint
CREATE INDEX `tasks_by_project` ON `tasks` (`owner`,("archived_at" is not null),(not ("status" = 'completed' and "turn_blocked_on_owner" is not "current_turn" and not "marked_unread" and "last_read_event_id" >= "last_activity_event_id")),`pin_position`,`project`,`created_at`,`key`,`id`);