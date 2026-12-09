-- Connecting an app to /mcp by OAuth (signing in and pressing Allow) writes
-- an oauth_consents row from inside Better Auth, where core can't add an audit
-- row in the same transaction. This trigger writes it in the same statement
-- instead, as audit_password_update does for passwords (0082). Disconnecting
-- goes through core (oauth-apps.ts), which deletes the consent and audits it.
-- A re-consent that only changes scopes is an update, not a new connection.
CREATE TRIGGER `audit_oauth_app_connected`
AFTER INSERT ON `oauth_consents`
WHEN NEW.`user_id` IS NOT NULL
BEGIN
	INSERT INTO `audit_log` (`id`, `ts`, `actor`, `source`, `action`, `entity_type`, `entity_id`, `project_id`, `detail`, `event`)
	VALUES (
		lower(hex(randomblob(6))),
		CAST(unixepoch('subsec') * 1000 AS INTEGER),
		NEW.`user_id`,
		'web',
		'create',
		'oauth_app',
		NEW.`client_id`,
		NULL,
		'',
		json_object(
			'type', 'oauth_app.connected',
			'clientId', NEW.`client_id`,
			'name', COALESCE(
				(SELECT `name` FROM `oauth_clients` WHERE `client_id` = NEW.`client_id`),
				NEW.`client_id`
			)
		)
	);
END;
