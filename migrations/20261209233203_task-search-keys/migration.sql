CREATE TABLE `task_search_keys` (
	`key` integer PRIMARY KEY,
	`task_id` text NOT NULL UNIQUE,
	CONSTRAINT `fk_task_search_keys_task_id_tasks_id_fk` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE CASCADE
);
