CREATE TABLE `oauth_write_boundary` (
	`id` integer PRIMARY KEY NOT NULL,
	`phase` text NOT NULL,
	`challenge` text NOT NULL,
	`closed_at_ms` integer NOT NULL,
	`opened_at_ms` integer,
	`database_id` text,
	`legacy_changed_at_ms` integer
);
--> statement-breakpoint
ALTER TABLE `account` ADD `oauth_write_started_at_ms` integer;--> statement-breakpoint
ALTER TABLE `user` ADD `oauth_write_started_at_ms` integer;
--> statement-breakpoint
INSERT INTO oauth_write_boundary(id,phase,challenge,closed_at_ms)
VALUES (1,'preparing',lower(hex(randomblob(16))),CAST(unixepoch('now','subsec')*1000 AS INTEGER));
--> statement-breakpoint
-- 開放後も旧SQLは開始証明を渡せません。成功した書き込みの証明は同じ文で消します。
CREATE TRIGGER oauth_registered_user_write_boundary BEFORE INSERT ON user
WHEN COALESCE(NEW.isAnonymous,0)=0 AND NOT EXISTS(
  SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='open'
    AND opened_at_ms BETWEEN 0 AND CAST(unixepoch('now','subsec')*1000 AS INTEGER)
    AND (NEW.oauth_write_started_at_ms > opened_at_ms
      AND NEW.oauth_write_started_at_ms BETWEEN CAST(unixepoch('now','subsec')*1000 AS INTEGER)-599999
        AND CAST(unixepoch('now','subsec')*1000 AS INTEGER)))
BEGIN
  SELECT RAISE(ABORT,'oauth registration closed');
END;
--> statement-breakpoint
CREATE TRIGGER oauth_credential_write_boundary BEFORE INSERT ON account
WHEN NEW.providerId IN ('google','discord') AND NOT EXISTS(
  SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='open'
    AND opened_at_ms BETWEEN 0 AND CAST(unixepoch('now','subsec')*1000 AS INTEGER)
    AND (NEW.oauth_write_started_at_ms > opened_at_ms
      AND NEW.oauth_write_started_at_ms BETWEEN CAST(unixepoch('now','subsec')*1000 AS INTEGER)-599999
        AND CAST(unixepoch('now','subsec')*1000 AS INTEGER)))
BEGIN
  SELECT RAISE(ABORT,'oauth registration closed');
END;
--> statement-breakpoint
CREATE TRIGGER oauth_clear_user_write_start AFTER INSERT ON user
WHEN NEW.oauth_write_started_at_ms IS NOT NULL
BEGIN
  UPDATE user SET oauth_write_started_at_ms=NULL WHERE id=NEW.id;
END;
--> statement-breakpoint
CREATE TRIGGER oauth_clear_credential_write_start AFTER INSERT ON account
WHEN NEW.oauth_write_started_at_ms IS NOT NULL
BEGIN
  UPDATE account SET oauth_write_started_at_ms=NULL WHERE id=NEW.id;
END;
--> statement-breakpoint
CREATE TRIGGER deletion_no_legacy_acceptance BEFORE INSERT ON deleted_accounts
WHEN NEW.provider IS NOT NULL OR NEW.revocation_token IS NOT NULL
BEGIN
  SELECT RAISE(ABORT,'legacy deletion acceptance closed');
END;
--> statement-breakpoint
CREATE TRIGGER deletion_no_legacy_completion BEFORE UPDATE OF completed_at_ms ON deleted_accounts
WHEN NEW.completed_at_ms IS NOT NULL AND OLD.completed_at_ms IS NULL AND (
  NEW.revocation_token IS NOT NULL OR
  EXISTS(SELECT 1 FROM deletion_revocations WHERE account_id=OLD.id) OR
  EXISTS(SELECT 1 FROM deletion_provider_holds WHERE account_id=OLD.id) OR
  EXISTS(SELECT 1 FROM deletion_revocation_attempts WHERE account_id=OLD.id))
BEGIN
  SELECT RAISE(ABORT,'deletion revocation pending');
END;
--> statement-breakpoint
CREATE TRIGGER deletion_legacy_change_boundary AFTER UPDATE OF revocation_token,completed_at_ms ON deleted_accounts
WHEN (OLD.revocation_token IS NOT NULL AND NEW.revocation_token IS NULL)
  OR (OLD.provider IS NOT NULL AND OLD.completed_at_ms IS NULL AND NEW.completed_at_ms IS NOT NULL)
BEGIN
  UPDATE oauth_write_boundary SET legacy_changed_at_ms=MAX(COALESCE(legacy_changed_at_ms,0),CAST(unixepoch('now','subsec')*1000 AS INTEGER))
  WHERE id=1;
END;
