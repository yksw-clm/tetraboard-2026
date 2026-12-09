-- D1 を先に更新する間、旧 Worker の UPSERT には 0065 と同じ条件の索引が必要です。
CREATE UNIQUE INDEX `account_user_login_provider_legacy_idx` ON `account` (`userId`,`providerId`) WHERE "providerId" = 'google' OR "providerId" = 'discord';--> statement-breakpoint
DROP INDEX `account_user_login_provider_idx`;--> statement-breakpoint
CREATE UNIQUE INDEX `account_user_login_provider_idx` ON `account` (`userId`,`providerId`) WHERE "providerId" IN ('google','discord','twitter');
--> statement-breakpoint
DROP TRIGGER oauth_credential_write_boundary;
--> statement-breakpoint
CREATE TRIGGER oauth_credential_write_boundary BEFORE INSERT ON account
WHEN NEW.providerId IN ('google','discord','twitter') AND NOT EXISTS(
  SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='open'
    AND opened_at_ms BETWEEN 0 AND CAST(unixepoch('now','subsec')*1000 AS INTEGER)
    AND (NEW.oauth_write_started_at_ms > opened_at_ms
      AND NEW.oauth_write_started_at_ms BETWEEN CAST(unixepoch('now','subsec')*1000 AS INTEGER)-599999
        AND CAST(unixepoch('now','subsec')*1000 AS INTEGER)))
BEGIN
  SELECT RAISE(ABORT,'oauth registration closed');
END;
