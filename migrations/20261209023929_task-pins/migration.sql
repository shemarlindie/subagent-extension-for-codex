CREATE TABLE `task_pins` (
	`task_id` text PRIMARY KEY,
	`position` integer NOT NULL,
	CONSTRAINT `fk_task_pins_task_id_tasks_id_fk` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE CASCADE
);
