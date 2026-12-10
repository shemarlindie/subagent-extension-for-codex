-- Moves the owner's state onto the task row.
UPDATE `tasks` SET `archived_at` = `a`.`archived_at`, `archive_cleaned_at` = `a`.`cleaned_at`
FROM `task_archive` `a` WHERE `a`.`task_id` = `tasks`.`id`;
--> statement-breakpoint
UPDATE `tasks` SET `pin_position` = `p`.`position`
FROM `task_pins` `p` WHERE `p`.`task_id` = `tasks`.`id`;
--> statement-breakpoint
UPDATE `tasks` SET `last_read_event_id` = `r`.`through`, `marked_unread` = `r`.`unread`
FROM `task_read` `r` WHERE `r`.`task_id` = `tasks`.`id`;
--> statement-breakpoint
-- The newest event that makes a task unread, as `READ_EVENTS` lists them.
UPDATE `tasks` SET `last_activity_event_id` = coalesce((
  SELECT max(`id`) FROM `events`
  WHERE `task_id` = `tasks`.`id` AND `type` IN (
    'agent.message', 'agent.reply', 'agent.visual', 'task.turn_ended',
    'task.failed', 'agent.input_required'
  )
), 0);
--> statement-breakpoint
-- The turn of the newest reply, when it ended with a blocked wrap-up.
UPDATE `tasks` SET `turn_blocked_on_owner` = (
  SELECT CASE
    WHEN json_extract(`reply`.`data`, '$.wrap_up.blocked') = 1
      AND json_type(`reply`.`data`, '$.turn') IN ('integer', 'real')
    THEN json_extract(`reply`.`data`, '$.turn')
  END
  FROM `events` `reply`
  WHERE `reply`.`task_id` = `tasks`.`id` AND `reply`.`type` = 'agent.reply'
  ORDER BY `reply`.`id` DESC LIMIT 1
);
--> statement-breakpoint
-- The row's columns now hold these fields.
UPDATE `tasks` SET `body` = json_remove(
  `body`, '$.id', '$.owner', '$.status', '$.created_at', '$.conversation_id', '$.repository'
);
--> statement-breakpoint
-- Rebuilds the search index keyed by `tasks.key`. Dropping the old `tasks`
-- table removed the triggers that kept it current.
DROP TABLE `task_search`;
--> statement-breakpoint
CREATE VIRTUAL TABLE `task_search` USING fts5(
  `text`,
  tokenize = 'trigram',
  content = '',
  contentless_delete = 1
);
--> statement-breakpoint
INSERT INTO `task_search` (`rowid`, `text`)
SELECT `key`,
  coalesce(json_extract(`body`, '$.title'), '') || ' ' ||
  coalesce(json_extract(`body`, '$.description'), '') || ' ' ||
  coalesce(json_extract(`body`, '$.worker_profile'), '') || ' ' || `id`
FROM `tasks`;
--> statement-breakpoint
CREATE TRIGGER `task_search_insert` AFTER INSERT ON `tasks` BEGIN
  INSERT INTO `task_search` (`rowid`, `text`) VALUES (
    new.`key`,
    coalesce(json_extract(new.`body`, '$.title'), '') || ' ' ||
    coalesce(json_extract(new.`body`, '$.description'), '') || ' ' ||
    coalesce(json_extract(new.`body`, '$.worker_profile'), '') || ' ' || new.`id`
  );
END;
--> statement-breakpoint
-- Most saves leave the searched text as it was and skip the index.
CREATE TRIGGER `task_search_update` AFTER UPDATE OF `body` ON `tasks`
WHEN json_extract(old.`body`, '$.title') IS NOT json_extract(new.`body`, '$.title')
  OR json_extract(old.`body`, '$.description') IS NOT json_extract(new.`body`, '$.description')
  OR json_extract(old.`body`, '$.worker_profile') IS NOT json_extract(new.`body`, '$.worker_profile')
BEGIN
  DELETE FROM `task_search` WHERE `rowid` = new.`key`;
  INSERT INTO `task_search` (`rowid`, `text`) VALUES (
    new.`key`,
    coalesce(json_extract(new.`body`, '$.title'), '') || ' ' ||
    coalesce(json_extract(new.`body`, '$.description'), '') || ' ' ||
    coalesce(json_extract(new.`body`, '$.worker_profile'), '') || ' ' || new.`id`
  );
END;
--> statement-breakpoint
CREATE TRIGGER `task_search_delete` AFTER DELETE ON `tasks` BEGIN
  DELETE FROM `task_search` WHERE `rowid` = old.`key`;
END;
