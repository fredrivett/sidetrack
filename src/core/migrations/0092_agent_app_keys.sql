PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_agents` (
	`user_id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`handle` text NOT NULL,
	`url` text,
	`app` text,
	`secret` text NOT NULL,
	`last_delivery_at` integer,
	`last_delivery_status` integer,
	`last_delivery_ok` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_agents`("user_id", "owner_id", "handle", "url", "secret", "last_delivery_at", "last_delivery_status", "last_delivery_ok", "created_at") SELECT "user_id", "owner_id", "handle", "url", "secret", "last_delivery_at", "last_delivery_status", "last_delivery_ok", "created_at" FROM `agents`;--> statement-breakpoint
DROP TABLE `agents`;--> statement-breakpoint
ALTER TABLE `__new_agents` RENAME TO `agents`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `agents_owner_handle` ON `agents` (`owner_id`,`handle`);--> statement-breakpoint
ALTER TABLE `api_keys` ADD `app` text;