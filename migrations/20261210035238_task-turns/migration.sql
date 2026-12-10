CREATE TABLE `task_turns` (
	`task_id` text NOT NULL,
	`turn` integer NOT NULL,
	`plan` text,
	`root_finished_at` text,
	`sent_before_turn` integer,
	`budget_raised_cost` integer DEFAULT false NOT NULL,
	`budget_raised_runtime` integer DEFAULT false NOT NULL,
	`ended_event_id` integer,
	CONSTRAINT `task_turns_pk` PRIMARY KEY(`task_id`, `turn`),
	CONSTRAINT `fk_task_turns_task_id_tasks_id_fk` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE `tasks` ADD `current_turn` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
UPDATE `tasks` SET `current_turn` = coalesce(json_extract(`body`, '$.turn'), 0);
--> statement-breakpoint
-- The attention expression now reads `current_turn`.
DROP INDEX `tasks_list`;
--> statement-breakpoint
CREATE INDEX `tasks_list` ON `tasks` (`owner`,("archived_at" is not null),(not ("status" = 'completed' and "turn_blocked_on_owner" is not "current_turn" and not "marked_unread" and "last_read_event_id" >= "last_activity_event_id")),`pin_position`,`repository`,`created_at`,`key`,`id`);
--> statement-breakpoint
-- The current turn's state. A budget raised for an earlier turn no longer applies.
INSERT INTO `task_turns` (`task_id`, `turn`, `plan`, `root_finished_at`, `sent_before_turn`, `budget_raised_cost`, `budget_raised_runtime`)
SELECT `id`, `current_turn`,
  json_extract(`body`, '$.plan'),
  json_extract(`body`, '$.root_finished_at'),
  json_extract(`body`, '$.sent_before_turn'),
  coalesce(json_extract(`body`, '$.budget_raised_for_turn.turn') = `current_turn`
    AND json_extract(`body`, '$.budget_raised_for_turn.cost'), 0),
  coalesce(json_extract(`body`, '$.budget_raised_for_turn.turn') = `current_turn`
    AND json_extract(`body`, '$.budget_raised_for_turn.runtime'), 0)
FROM `tasks` WHERE `current_turn` > 0;
--> statement-breakpoint
-- Each turn's first `task.turn_ended` event.
INSERT INTO `task_turns` (`task_id`, `turn`, `ended_event_id`)
SELECT `task_id`, json_extract(`data`, '$.turn'), min(`id`) FROM `events`
WHERE `type` = 'task.turn_ended'
GROUP BY `task_id`, json_extract(`data`, '$.turn')
ON CONFLICT (`task_id`, `turn`) DO UPDATE SET `ended_event_id` = excluded.`ended_event_id`;
--> statement-breakpoint
UPDATE `tasks` SET `body` = json_remove(
  `body`, '$.turn', '$.plan', '$.root_finished_at', '$.sent_before_turn', '$.budget_raised_for_turn'
);
