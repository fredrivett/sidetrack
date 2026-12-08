CREATE TABLE `attachments` (
	`id` text PRIMARY KEY NOT NULL,
	`item_id` text,
	`user_id` text NOT NULL,
	`content_type` text,
	`data` blob,
	`width` integer,
	`height` integer,
	`upload_token_hash` text,
	`upload_expires_at` integer,
	`pending_item_id` text,
	`origin` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`pending_item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `attachments_item` ON `attachments` (`item_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `attachments_user_created` ON `attachments` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `attachments_pending` ON `attachments` (`pending_item_id`,`upload_expires_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `attachments_upload_token` ON `attachments` (`upload_token_hash`);