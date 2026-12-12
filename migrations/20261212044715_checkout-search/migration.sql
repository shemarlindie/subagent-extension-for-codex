DROP TRIGGER task_search_insert;
--> statement-breakpoint
DROP TRIGGER task_search_update;
--> statement-breakpoint
DELETE FROM task_search;
--> statement-breakpoint
INSERT INTO task_search(rowid, text)
SELECT key,
    coalesce(json_extract(body, '$.title'), '') || ' ' ||
    coalesce(json_extract(body, '$.description'), '') || ' ' ||
    coalesce(json_extract(body, '$.worker_profile'), '') || ' ' ||
    id || ' ' ||
    repository || ' ' ||
    coalesce(json_extract(body, '$.checkout_branch'), '')
FROM tasks;
--> statement-breakpoint
CREATE TRIGGER task_search_insert AFTER INSERT ON tasks BEGIN
  INSERT INTO task_search(rowid, text) VALUES (
    new.key,
    coalesce(json_extract(new.body, '$.title'), '') || ' ' ||
    coalesce(json_extract(new.body, '$.description'), '') || ' ' ||
    coalesce(json_extract(new.body, '$.worker_profile'), '') || ' ' ||
    new.id || ' ' ||
    new.repository || ' ' ||
    coalesce(json_extract(new.body, '$.checkout_branch'), '')
  );
END;
--> statement-breakpoint
CREATE TRIGGER task_search_update AFTER UPDATE OF body, repository ON tasks
WHEN old.repository IS NOT new.repository
  OR json_extract(old.body, '$.title') IS NOT json_extract(new.body, '$.title')
  OR json_extract(old.body, '$.description') IS NOT json_extract(new.body, '$.description')
  OR json_extract(old.body, '$.worker_profile') IS NOT json_extract(new.body, '$.worker_profile')
  OR json_extract(old.body, '$.checkout_branch') IS NOT json_extract(new.body, '$.checkout_branch')
BEGIN
  DELETE FROM task_search WHERE rowid = new.key;
  INSERT INTO task_search(rowid, text) VALUES (
    new.key,
    coalesce(json_extract(new.body, '$.title'), '') || ' ' ||
    coalesce(json_extract(new.body, '$.description'), '') || ' ' ||
    coalesce(json_extract(new.body, '$.worker_profile'), '') || ' ' ||
    new.id || ' ' ||
    new.repository || ' ' ||
    coalesce(json_extract(new.body, '$.checkout_branch'), '')
  );
END;
