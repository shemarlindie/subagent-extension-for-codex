CREATE TABLE `task_turns` (
	`task_id` text NOT NULL,
	`turn` integer NOT NULL,
	`started_at` text,
	`plan` text,
	`root_finished_at` text,
	`sent_before_turn` integer,
	`budget_raised_cost` integer DEFAULT false NOT NULL,
	`budget_raised_runtime` integer DEFAULT false NOT NULL,
	`ended_event_id` integer,
	`ended_at` text,
	`outcome` text,
	`runtime_ms` integer,
	`cost_usd` real,
	`error` text,
	`error_code` text,
	CONSTRAINT `task_turns_pk` PRIMARY KEY(`task_id`, `turn`),
	CONSTRAINT `fk_task_turns_task_id_tasks_id_fk` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE `tasks` ADD `current_turn` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
UPDATE `tasks` SET `current_turn` = json_extract(`body`, '$.turn');
--> statement-breakpoint
-- The attention expression now reads `current_turn`.
DROP INDEX `tasks_list`;
--> statement-breakpoint
CREATE INDEX `tasks_list` ON `tasks` (`owner`,("archived_at" is not null),(not ("status" = 'completed' and "turn_blocked_on_owner" is not "current_turn" and not "marked_unread" and "last_read_event_id" >= "last_activity_event_id")),`pin_position`,`repository`,`created_at`,`key`,`id`);
--> statement-breakpoint
INSERT INTO `task_turns` (`task_id`, `turn`, `started_at`)
SELECT `task_id`, json_extract(`data`, '$.turn'), `timestamp` FROM `events`
WHERE `type` = 'task.started';
--> statement-breakpoint
-- A turn that failed before its worker started has no row yet.
INSERT INTO `task_turns` (`task_id`, `turn`, `ended_event_id`, `ended_at`, `outcome`, `runtime_ms`, `cost_usd`)
SELECT `task_id`, json_extract(`data`, '$.turn'), `id`, `timestamp`,
  json_extract(`data`, '$.outcome'), json_extract(`data`, '$.runtime_ms'), json_extract(`data`, '$.cost_usd')
FROM `events` WHERE `type` = 'task.turn_ended'
ON CONFLICT (`task_id`, `turn`) DO UPDATE SET
  `ended_event_id` = excluded.`ended_event_id`, `ended_at` = excluded.`ended_at`,
  `outcome` = excluded.`outcome`, `runtime_ms` = excluded.`runtime_ms`, `cost_usd` = excluded.`cost_usd`;
--> statement-breakpoint
-- The error is on the status event that follows the turn's end.
UPDATE `task_turns` SET (`error`, `error_code`) = (
  SELECT json_extract(`data`, '$.error'), json_extract(`data`, '$.error_code') FROM `events`
  WHERE `events`.`task_id` = `task_turns`.`task_id` AND `events`.`id` > `task_turns`.`ended_event_id`
    AND `type` IN ('task.queued', 'task.completed', 'task.failed', 'task.interrupted')
  ORDER BY `events`.`id` LIMIT 1
) WHERE `outcome` IN ('failed', 'interrupted');
--> statement-breakpoint
-- The current turn's state. A budget raised for an earlier turn no longer applies.
INSERT INTO `task_turns` (`task_id`, `turn`, `started_at`, `plan`, `root_finished_at`, `sent_before_turn`, `budget_raised_cost`, `budget_raised_runtime`)
SELECT `id`, `current_turn`,
  json_extract(`body`, '$.run_started_at'),
  json_extract(`body`, '$.plan'),
  json_extract(`body`, '$.root_finished_at'),
  json_extract(`body`, '$.sent_before_turn'),
  coalesce(json_extract(`body`, '$.budget_raised_for_turn.turn') = `current_turn`
    AND json_extract(`body`, '$.budget_raised_for_turn.cost'), 0),
  coalesce(json_extract(`body`, '$.budget_raised_for_turn.turn') = `current_turn`
    AND json_extract(`body`, '$.budget_raised_for_turn.runtime'), 0)
FROM `tasks` WHERE `current_turn` > 0
ON CONFLICT (`task_id`, `turn`) DO UPDATE SET
  `started_at` = coalesce(excluded.`started_at`, `started_at`), `plan` = excluded.`plan`,
  `root_finished_at` = excluded.`root_finished_at`, `sent_before_turn` = excluded.`sent_before_turn`,
  `budget_raised_cost` = excluded.`budget_raised_cost`, `budget_raised_runtime` = excluded.`budget_raised_runtime`;
--> statement-breakpoint
UPDATE `tasks` SET `body` = json_remove(
  `body`, '$.turn', '$.run_started_at', '$.plan', '$.root_finished_at', '$.sent_before_turn', '$.budget_raised_for_turn'
);
