INSERT INTO `task_workspaces` (`task_id`, `strategy`, `path`, `branch`, `base_commit`, `no_git`, `fallback`, `removed_at`, `branch_deleted_at`)
SELECT `id`,
  json_extract(`body`, '$.workspace_strategy'),
  json_extract(`body`, '$.workspace'),
  json_extract(`body`, '$.branch'),
  json_extract(`body`, '$.base_commit'),
  coalesce(json_extract(`body`, '$.no_git'), 0),
  json_extract(`body`, '$.workspace_fallback'),
  CASE WHEN json_extract(`body`, '$.workspace_removed') THEN coalesce(
    (SELECT max(`timestamp`) FROM `events` WHERE `task_id` = `tasks`.`id` AND `type` = 'task.worktree_removed'),
    json_extract(`body`, '$.updated_at')
  ) END,
  CASE WHEN json_extract(`body`, '$.branch_deleted') THEN coalesce(
    (SELECT max(`timestamp`) FROM `events` WHERE `task_id` = `tasks`.`id` AND `type` = 'task.branch_deleted'),
    json_extract(`body`, '$.updated_at')
  ) END
FROM `tasks`;
--> statement-breakpoint
INSERT INTO `task_sessions` (`task_id`, `session_id`, `owner`, `state_ref`, `cost_usd`, `deletion_version`, `folder_trust_pending`)
SELECT `id`,
  json_extract(`body`, '$.session_id'),
  json_extract(`body`, '$.session_owner'),
  json_extract(`body`, '$.session_state_ref'),
  json_extract(`body`, '$.session_cost_usd'),
  json_extract(`body`, '$.session_deletion_version'),
  coalesce(json_extract(`body`, '$.folder_trust_pending'), 0)
FROM `tasks`;
--> statement-breakpoint
UPDATE `tasks` SET
  `created_by` = json_extract(`body`, '$.created_by'),
  `provider` = json_extract(`body`, '$.provider'),
  `model` = json_extract(`body`, '$.model'),
  `waiting_reason` = json_extract(`body`, '$.waiting_reason'),
  `runtime_ms` = coalesce(json_extract(`body`, '$.runtime_ms'), 0),
  `cost_usd` = json_extract(`body`, '$.cost_usd'),
  `error` = json_extract(`body`, '$.error'),
  `error_code` = json_extract(`body`, '$.error_code'),
  `visuals` = json_extract(`body`, '$.visuals'),
  `body` = json_remove(
    `body`, '$.created_by', '$.provider', '$.model', '$.waiting_reason', '$.runtime_ms', '$.cost_usd',
    '$.error', '$.error_code', '$.visuals', '$.workspace_strategy', '$.workspace', '$.branch', '$.base_commit',
    '$.no_git', '$.workspace_fallback', '$.workspace_removed', '$.branch_deleted', '$.session_id',
    '$.session_owner', '$.session_state_ref', '$.session_cost_usd', '$.session_deletion_version',
    '$.folder_trust_pending'
  );
