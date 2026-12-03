CREATE TABLE `devices` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`kind` text NOT NULL,
	`install_id` text NOT NULL,
	`name` text NOT NULL,
	`app_version` text,
	`created_at` integer NOT NULL,
	`last_seen_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `devices_user_install` ON `devices` (`user_id`,`install_id`);--> statement-breakpoint
ALTER TABLE `audit_log` ADD `device_id` text;--> statement-breakpoint
ALTER TABLE `audit_log` ADD `device_name` text;