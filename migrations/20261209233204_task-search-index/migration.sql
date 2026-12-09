-- Indexes the text task list searches match, as `matchesSearch` joins it:
-- title, description, worker profile and ID, separated by spaces. The
-- trigram tokenizer folds case and matches any substring of three or more
-- characters. Each row's rowid is the task's key in `task_search_keys`.
CREATE VIRTUAL TABLE `task_search` USING fts5(
  `text`,
  tokenize = 'trigram',
  content = '',
  contentless_delete = 1
);
--> statement-breakpoint
INSERT INTO `task_search_keys` (`task_id`) SELECT `id` FROM `tasks`;
--> statement-breakpoint
INSERT INTO `task_search` (`rowid`, `text`)
SELECT `k`.`key`,
  coalesce(json_extract(`t`.`body`, '$.title'), '') || ' ' ||
  coalesce(json_extract(`t`.`body`, '$.description'), '') || ' ' ||
  coalesce(json_extract(`t`.`body`, '$.worker_profile'), '') || ' ' || `t`.`id`
FROM `tasks` `t`
JOIN `task_search_keys` `k` ON `k`.`task_id` = `t`.`id`;
--> statement-breakpoint
CREATE TRIGGER `task_search_insert` AFTER INSERT ON `tasks` BEGIN
  INSERT INTO `task_search_keys` (`task_id`) VALUES (new.`id`);
  INSERT INTO `task_search` (`rowid`, `text`) VALUES (
    (SELECT `key` FROM `task_search_keys` WHERE `task_id` = new.`id`),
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
  DELETE FROM `task_search`
  WHERE `rowid` = (SELECT `key` FROM `task_search_keys` WHERE `task_id` = new.`id`);
  INSERT INTO `task_search` (`rowid`, `text`) VALUES (
    (SELECT `key` FROM `task_search_keys` WHERE `task_id` = new.`id`),
    coalesce(json_extract(new.`body`, '$.title'), '') || ' ' ||
    coalesce(json_extract(new.`body`, '$.description'), '') || ' ' ||
    coalesce(json_extract(new.`body`, '$.worker_profile'), '') || ' ' || new.`id`
  );
END;
--> statement-breakpoint
-- Runs before the delete cascades to the task's key.
CREATE TRIGGER `task_search_delete` BEFORE DELETE ON `tasks` BEGIN
  DELETE FROM `task_search`
  WHERE `rowid` = (SELECT `key` FROM `task_search_keys` WHERE `task_id` = old.`id`);
END;
