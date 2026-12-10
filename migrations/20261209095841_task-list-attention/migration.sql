ALTER TABLE `tasks` ADD `repository` text GENERATED ALWAYS AS (json_extract(body, '$.repository')) VIRTUAL;--> statement-breakpoint
ALTER TABLE `tasks` ADD `attention` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
DROP INDEX IF EXISTS `tasks_owner_created`;--> statement-breakpoint
CREATE INDEX `tasks_owner_newest` ON `tasks` (`owner`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `tasks_owner_attention` ON `tasks` (`owner`,`attention`,`repository`,`created_at`,`id`);