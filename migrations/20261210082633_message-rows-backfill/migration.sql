-- A message the session received records the turn that took it: the running turn
-- for a steer, or the next turn to start after it was sent.
UPDATE `task_messages` SET
  `delivery` = (
    SELECT json_extract(`data`, '$.delivery') FROM `events`
    WHERE `events`.`task_id` = `task_messages`.`task_id` AND `type` = 'task.instruction'
      AND json_extract(`data`, '$.message_id') = `message_id`
    ORDER BY `id` LIMIT 1
  ),
  `turn` = CASE WHEN `seq` < (
    SELECT coalesce(`sent_before_turn`, json_extract(`body`, '$.instructions_sent')) FROM `tasks`
    LEFT JOIN `task_turns` ON `task_turns`.`task_id` = `tasks`.`id` AND `task_turns`.`turn` = `current_turn`
    WHERE `tasks`.`id` = `task_messages`.`task_id`
  ) THEN coalesce(
    (
      SELECT json_extract(`started`.`data`, '$.turn') FROM `events` `taken`
      JOIN `events` `started` ON `started`.`task_id` = `taken`.`task_id`
        AND `started`.`type` = 'task.started' AND `started`.`id` < `taken`.`id`
      WHERE `taken`.`task_id` = `task_messages`.`task_id` AND `taken`.`type` = 'task.steer_taken'
        AND json_extract(`taken`.`data`, '$.message_id') = `message_id`
      ORDER BY `started`.`id` DESC LIMIT 1
    ),
    (
      SELECT json_extract(`started`.`data`, '$.turn') FROM `events` `sent`
      JOIN `events` `started` ON `started`.`task_id` = `sent`.`task_id`
        AND `started`.`type` = 'task.started' AND `started`.`id` > `sent`.`id`
      WHERE `sent`.`task_id` = `task_messages`.`task_id` AND `sent`.`type` = 'task.instruction'
        AND json_extract(`sent`.`data`, '$.message_id') = `message_id`
      ORDER BY `started`.`id` LIMIT 1
    ),
    (SELECT `current_turn` FROM `tasks` WHERE `tasks`.`id` = `task_messages`.`task_id`)
  ) END;
--> statement-breakpoint
-- Steers the running turn hasn't taken, then the queue and the messages removed from it.
INSERT INTO `task_messages` (`task_id`, `message_id`, `state`, `seq`, `message`, `sender`, `delivery`, `recorded`, `submission`, `attachment_titles`)
SELECT `tasks`.`id`, json_extract(`m`.`value`, '$.id'), `list`.`state`, `m`.`key`,
  json_extract(`m`.`value`, '$.message'), json_extract(`m`.`value`, '$.from'),
  coalesce(json_extract(`m`.`value`, '$.delivery'), 'steer'),
  `list`.`state` = 'steering' OR coalesce(json_extract(`m`.`value`, '$.recorded'), 0),
  json_extract(`m`.`value`, '$.submission'), json_extract(`m`.`value`, '$.attachment_titles')
FROM `tasks`
JOIN (
  SELECT 'steering' AS `state`, '$.pending_steers' AS `path`
  UNION ALL SELECT 'queued', '$.queue'
  UNION ALL SELECT 'removed', '$.removed_queue'
) `list`
JOIN json_each(`tasks`.`body`, `list`.`path`) `m`;
--> statement-breakpoint
-- What the user decided about a steer whose delivery was uncertain.
UPDATE `task_messages` SET
  `resend` = json_extract(`d`.`value`, '$.resend'),
  `submission_id` = CASE WHEN `state` <> 'delivered' OR `turn` IS NULL
    THEN json_extract(`d`.`value`, '$.submission_id') END
FROM `tasks`, json_each(`tasks`.`body`, '$.steer_decisions') `d`
WHERE `tasks`.`id` = `task_messages`.`task_id` AND `d`.`key` = `message_id`;
--> statement-breakpoint
UPDATE `task_messages` SET
  `request_id` = `r`.`request_id`, `fingerprint` = `r`.`fingerprint`, `accepted_as` = `r`.`state`
FROM `task_send_receipts` `r`
WHERE `r`.`task_id` = `task_messages`.`task_id` AND `r`.`message_id` = `task_messages`.`message_id`;
--> statement-breakpoint
INSERT INTO `task_input_requests` (`id`, `task_id`, `turn`, `kind`, `tool`, `input`, `presentation`, `required_decider`)
SELECT json_extract(`body`, '$.pending_input.id'), `id`, `current_turn`,
  json_extract(`body`, '$.pending_input.kind'), json_extract(`body`, '$.pending_input.tool'),
  json_extract(`body`, '$.pending_input.input'), json_extract(`body`, '$.pending_input.presentation'),
  json_extract(`body`, '$.pending_input.required_decider')
FROM `tasks` WHERE json_extract(`body`, '$.pending_input') IS NOT NULL;
--> statement-breakpoint
UPDATE `tasks` SET
  `queue_paused` = coalesce(json_extract(`body`, '$.queue_paused'), 0),
  `retry_pending` = coalesce(json_extract(`body`, '$.retry_pending'), 0),
  `body` = json_remove(
    `body`, '$.queue', '$.pending_steers', '$.removed_queue', '$.steer_decisions', '$.instructions_sent',
    '$.next_submission_id', '$.queue_paused', '$.retry_pending', '$.pending_input'
  );
