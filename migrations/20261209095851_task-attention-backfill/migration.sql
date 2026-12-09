-- Clears `attention` for completed tasks the owner has read that aren't blocked
-- on them, as the store decides for later writes: the latest reply didn't end
-- its turn blocked, the task isn't marked unread and no reply, outcome or
-- request came after its read mark.
UPDATE `tasks`
SET `attention` = 0
WHERE `status` = 'completed'
  AND NOT coalesce((
    SELECT json_extract(`reply`.`data`, '$.wrap_up.blocked') = 1
      AND json_extract(`reply`.`data`, '$.turn') = json_extract(`tasks`.`body`, '$.turn')
    FROM `events` `reply`
    WHERE `reply`.`task_id` = `tasks`.`id` AND `reply`.`type` = 'agent.reply'
    ORDER BY `reply`.`id` DESC
    LIMIT 1
  ), 0)
  AND NOT coalesce((SELECT `unread` FROM `task_read` WHERE `task_id` = `tasks`.`id`), 0)
  AND coalesce((
    SELECT max(`latest`.`id`)
    FROM `events` `latest`
    WHERE `latest`.`task_id` = `tasks`.`id`
      AND `latest`.`type` IN (
        'agent.message',
        'agent.reply',
        'agent.visual',
        'task.turn_ended',
        'task.failed',
        'agent.input_required'
      )
  ), 0) <= coalesce((SELECT `through` FROM `task_read` WHERE `task_id` = `tasks`.`id`), 0);
