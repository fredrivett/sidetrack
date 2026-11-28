CREATE TABLE `agents` (
	`user_id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`handle` text NOT NULL,
	`url` text NOT NULL,
	`secret` text NOT NULL,
	`last_delivery_at` integer,
	`last_delivery_status` integer,
	`last_delivery_ok` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `agents_owner_handle` ON `agents` (`owner_id`,`handle`);--> statement-breakpoint
-- Sessions started through a key's webhook have no agent to stop them now:
-- end them, as unassigning would have.
UPDATE `agent_sessions` SET `finished_at` = (unixepoch() * 1000), `note` = 'Ended when agents moved to Settings → Agents'
WHERE `finished_at` IS NULL AND `agent_key_id` IN (SELECT `key_id` FROM `agent_webhooks`);--> statement-breakpoint
DROP TABLE `agent_webhooks`;--> statement-breakpoint
ALTER TABLE `users` ADD `is_agent` integer DEFAULT false NOT NULL;--> statement-breakpoint
-- An agent isn't an account in signup order: it takes no number.
DROP TRIGGER `users_number`;--> statement-breakpoint
CREATE TRIGGER `users_number`
AFTER INSERT ON `users`
WHEN NEW.`user_number` IS NULL AND NEW.`is_agent` = 0
BEGIN
	UPDATE `users`
	SET `user_number` = (SELECT COALESCE(MAX(`user_number`), 0) + 1 FROM `users`)
	WHERE `id` = NEW.`id`;
END;
