CREATE TABLE `day_plans` (
	`user_id` text NOT NULL,
	`day` text NOT NULL,
	`item_id` text NOT NULL,
	`part` text NOT NULL,
	PRIMARY KEY(`user_id`, `day`, `item_id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `day_plans_item` ON `day_plans` (`item_id`);