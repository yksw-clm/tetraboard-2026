CREATE TABLE `deletion_compatibility_attempts` (
	`claim_id` text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
ALTER TABLE `oauth_write_boundary` ADD `sealed_at_ms` integer;

--> statement-breakpoint
-- 固定元の境界行は更新、削除、置換のどの経路でも再利用できません。
CREATE TRIGGER oauth_source_boundary_update BEFORE UPDATE ON oauth_write_boundary
WHEN NEW.id<>1 OR OLD.phase='sealed' OR (OLD.phase='draining' AND (
  NEW.phase NOT IN ('draining','sealed') OR NEW.id IS NOT OLD.id
  OR NEW.challenge IS NOT OLD.challenge OR NEW.database_id IS NOT OLD.database_id
  OR NEW.closed_at_ms IS NOT OLD.closed_at_ms OR NEW.opened_at_ms IS NOT NULL))
BEGIN
  SELECT RAISE(ABORT,'oauth source cannot be reopened');
END;

--> statement-breakpoint
CREATE TRIGGER oauth_source_boundary_delete BEFORE DELETE ON oauth_write_boundary
WHEN OLD.phase IN ('draining','sealed')
BEGIN
  SELECT RAISE(ABORT,'oauth source cannot be replaced');
END;

--> statement-breakpoint
CREATE TRIGGER oauth_source_boundary_insert BEFORE INSERT ON oauth_write_boundary
WHEN NEW.id<>1 OR NEW.phase IN ('draining','sealed')
  OR EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase IN ('draining','sealed'))
BEGIN
  SELECT RAISE(ABORT,'oauth source cannot be replaced');
END;

--> statement-breakpoint
-- 占有期限の経過は未送信や外部結果の確定を証明しません。
CREATE TRIGGER oauth_source_seal_boundary BEFORE UPDATE OF phase,sealed_at_ms ON oauth_write_boundary
WHEN NEW.phase='sealed' AND (
  OLD.phase<>'draining' OR NEW.id<>1 OR NEW.database_id IS NULL OR NEW.sealed_at_ms IS NULL
  OR NEW.sealed_at_ms<OLD.closed_at_ms
  OR NEW.sealed_at_ms<>CAST(unixepoch('now','subsec')*1000 AS INTEGER)
  OR EXISTS(SELECT 1 FROM deletion_revocation_attempts)
  OR EXISTS(SELECT 1 FROM deletion_compatibility_attempts)
  OR EXISTS(SELECT 1 FROM deleted_accounts WHERE revocation_token IS NOT NULL
    OR revocation_claim_id IS NOT NULL OR revocation_claim_until_ms IS NOT NULL)
  OR EXISTS(SELECT 1 FROM deletion_revocations WHERE require_success=0
    OR revocation_claim_id IS NOT NULL OR revocation_claim_until_ms IS NOT NULL)
  OR EXISTS(SELECT 1 FROM deletion_provider_releases WHERE released_at_ms>NEW.sealed_at_ms)
)
BEGIN
  SELECT RAISE(ABORT,'oauth source has unresolved revocations');
END;

--> statement-breakpoint
CREATE TRIGGER deleted_accounts_source_draining_insert BEFORE INSERT ON deleted_accounts
WHEN EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='draining')
BEGIN
  SELECT RAISE(ABORT,'oauth source is draining');
END;

--> statement-breakpoint
CREATE TRIGGER deletion_revocation_attempts_source_draining_insert BEFORE INSERT ON deletion_revocation_attempts
WHEN EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='draining')
BEGIN
  SELECT RAISE(ABORT,'oauth source is draining');
END;

--> statement-breakpoint
CREATE TRIGGER deletion_compatibility_attempts_source_draining_insert BEFORE INSERT ON deletion_compatibility_attempts
WHEN EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='draining')
BEGIN
  SELECT RAISE(ABORT,'oauth source is draining');
END;

--> statement-breakpoint
CREATE TRIGGER deleted_accounts_source_draining_claim BEFORE UPDATE OF revocation_claim_id,revocation_claim_until_ms ON deleted_accounts
WHEN NEW.revocation_claim_id IS NOT NULL AND (NEW.revocation_claim_id IS NOT OLD.revocation_claim_id
  OR NEW.revocation_claim_until_ms IS NOT OLD.revocation_claim_until_ms)
  AND EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='draining')
BEGIN
  SELECT RAISE(ABORT,'oauth source is draining');
END;

--> statement-breakpoint
CREATE TRIGGER deletion_revocations_source_draining_claim BEFORE UPDATE OF revocation_claim_id,revocation_claim_until_ms ON deletion_revocations
WHEN NEW.revocation_claim_id IS NOT NULL AND (NEW.revocation_claim_id IS NOT OLD.revocation_claim_id
  OR NEW.revocation_claim_until_ms IS NOT OLD.revocation_claim_until_ms)
  AND EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='draining')
BEGIN
  SELECT RAISE(ABORT,'oauth source is draining');
END;

-- 元の照合点を、旧Worker・処理途中の応答・期限回収からも保護します。

--> statement-breakpoint
CREATE TRIGGER deleted_accounts_source_sealed_insert BEFORE INSERT ON deleted_accounts
WHEN EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='sealed')
BEGIN
  SELECT RAISE(ABORT,'oauth source is sealed');
END;

--> statement-breakpoint
CREATE TRIGGER deleted_accounts_source_sealed_update BEFORE UPDATE ON deleted_accounts
WHEN EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='sealed')
BEGIN
  SELECT RAISE(ABORT,'oauth source is sealed');
END;

--> statement-breakpoint
CREATE TRIGGER deleted_accounts_source_sealed_delete BEFORE DELETE ON deleted_accounts
WHEN EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='sealed')
BEGIN
  SELECT RAISE(ABORT,'oauth source is sealed');
END;

--> statement-breakpoint
CREATE TRIGGER deletion_revocations_source_sealed_insert BEFORE INSERT ON deletion_revocations
WHEN EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='sealed')
BEGIN
  SELECT RAISE(ABORT,'oauth source is sealed');
END;

--> statement-breakpoint
CREATE TRIGGER deletion_revocations_source_sealed_update BEFORE UPDATE ON deletion_revocations
WHEN EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='sealed')
BEGIN
  SELECT RAISE(ABORT,'oauth source is sealed');
END;

--> statement-breakpoint
CREATE TRIGGER deletion_revocations_source_sealed_delete BEFORE DELETE ON deletion_revocations
WHEN EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='sealed')
BEGIN
  SELECT RAISE(ABORT,'oauth source is sealed');
END;

--> statement-breakpoint
CREATE TRIGGER deletion_revocation_attempts_source_sealed_insert BEFORE INSERT ON deletion_revocation_attempts
WHEN EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='sealed')
BEGIN
  SELECT RAISE(ABORT,'oauth source is sealed');
END;

--> statement-breakpoint
CREATE TRIGGER deletion_revocation_attempts_source_sealed_update BEFORE UPDATE ON deletion_revocation_attempts
WHEN EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='sealed')
BEGIN
  SELECT RAISE(ABORT,'oauth source is sealed');
END;

--> statement-breakpoint
CREATE TRIGGER deletion_revocation_attempts_source_sealed_delete BEFORE DELETE ON deletion_revocation_attempts
WHEN EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='sealed')
BEGIN
  SELECT RAISE(ABORT,'oauth source is sealed');
END;

--> statement-breakpoint
CREATE TRIGGER deletion_compatibility_attempts_source_sealed_insert BEFORE INSERT ON deletion_compatibility_attempts
WHEN EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='sealed')
BEGIN
  SELECT RAISE(ABORT,'oauth source is sealed');
END;

--> statement-breakpoint
CREATE TRIGGER deletion_compatibility_attempts_source_sealed_update BEFORE UPDATE ON deletion_compatibility_attempts
WHEN EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='sealed')
BEGIN
  SELECT RAISE(ABORT,'oauth source is sealed');
END;

--> statement-breakpoint
CREATE TRIGGER deletion_compatibility_attempts_source_sealed_delete BEFORE DELETE ON deletion_compatibility_attempts
WHEN EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='sealed')
BEGIN
  SELECT RAISE(ABORT,'oauth source is sealed');
END;

--> statement-breakpoint
CREATE TRIGGER deletion_provider_holds_source_sealed_insert BEFORE INSERT ON deletion_provider_holds
WHEN EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='sealed')
BEGIN
  SELECT RAISE(ABORT,'oauth source is sealed');
END;

--> statement-breakpoint
CREATE TRIGGER deletion_provider_holds_source_sealed_update BEFORE UPDATE ON deletion_provider_holds
WHEN EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='sealed')
BEGIN
  SELECT RAISE(ABORT,'oauth source is sealed');
END;

--> statement-breakpoint
CREATE TRIGGER deletion_provider_holds_source_sealed_delete BEFORE DELETE ON deletion_provider_holds
WHEN EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='sealed')
BEGIN
  SELECT RAISE(ABORT,'oauth source is sealed');
END;

--> statement-breakpoint
CREATE TRIGGER deletion_provider_releases_source_sealed_insert BEFORE INSERT ON deletion_provider_releases
WHEN EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='sealed')
BEGIN
  SELECT RAISE(ABORT,'oauth source is sealed');
END;

--> statement-breakpoint
CREATE TRIGGER deletion_provider_releases_source_sealed_update BEFORE UPDATE ON deletion_provider_releases
WHEN EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='sealed')
BEGIN
  SELECT RAISE(ABORT,'oauth source is sealed');
END;

--> statement-breakpoint
CREATE TRIGGER deletion_provider_releases_source_sealed_delete BEFORE DELETE ON deletion_provider_releases
WHEN EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='sealed')
BEGIN
  SELECT RAISE(ABORT,'oauth source is sealed');
END;

--> statement-breakpoint
CREATE TRIGGER account_source_sealed_insert BEFORE INSERT ON account
WHEN EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='sealed')
BEGIN
  SELECT RAISE(ABORT,'oauth source is sealed');
END;

--> statement-breakpoint
CREATE TRIGGER account_source_sealed_update BEFORE UPDATE ON account
WHEN EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='sealed')
BEGIN
  SELECT RAISE(ABORT,'oauth source is sealed');
END;

--> statement-breakpoint
CREATE TRIGGER account_source_sealed_delete BEFORE DELETE ON account
WHEN EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='sealed')
BEGIN
  SELECT RAISE(ABORT,'oauth source is sealed');
END;

--> statement-breakpoint
CREATE TRIGGER deletion_images_source_sealed_insert BEFORE INSERT ON deletion_images
WHEN EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='sealed')
BEGIN
  SELECT RAISE(ABORT,'oauth source is sealed');
END;

--> statement-breakpoint
CREATE TRIGGER deletion_images_source_sealed_update BEFORE UPDATE ON deletion_images
WHEN EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='sealed')
BEGIN
  SELECT RAISE(ABORT,'oauth source is sealed');
END;

--> statement-breakpoint
CREATE TRIGGER deletion_images_source_sealed_delete BEFORE DELETE ON deletion_images
WHEN EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='sealed')
BEGIN
  SELECT RAISE(ABORT,'oauth source is sealed');
END;

--> statement-breakpoint
CREATE TRIGGER deletion_rooms_source_sealed_insert BEFORE INSERT ON deletion_rooms
WHEN EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='sealed')
BEGIN
  SELECT RAISE(ABORT,'oauth source is sealed');
END;

--> statement-breakpoint
CREATE TRIGGER deletion_rooms_source_sealed_update BEFORE UPDATE ON deletion_rooms
WHEN EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='sealed')
BEGIN
  SELECT RAISE(ABORT,'oauth source is sealed');
END;

--> statement-breakpoint
CREATE TRIGGER deletion_rooms_source_sealed_delete BEFORE DELETE ON deletion_rooms
WHEN EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='sealed')
BEGIN
  SELECT RAISE(ABORT,'oauth source is sealed');
END;

--> statement-breakpoint
-- Restoring is a separate target role. Older tools cannot freeze a live source into that role.
CREATE TRIGGER oauth_source_cannot_be_restoration_target BEFORE UPDATE OF phase ON oauth_write_boundary
WHEN OLD.phase='open' AND NEW.phase='restoring' AND NEW.database_id IS OLD.database_id
BEGIN
  SELECT RAISE(ABORT,'oauth source cannot be a restoration target');
END;

--> statement-breakpoint
CREATE TRIGGER oauth_source_drain_boundary BEFORE UPDATE OF phase ON oauth_write_boundary
WHEN NEW.phase='draining' AND OLD.phase<>'draining' AND (
  OLD.phase<>'open' OR NEW.id<>1 OR NEW.database_id IS NULL
  OR NEW.database_id IS NOT OLD.database_id OR NEW.opened_at_ms IS NOT NULL OR NEW.sealed_at_ms IS NOT NULL
  OR NEW.closed_at_ms<>CAST(unixepoch('now','subsec')*1000 AS INTEGER)
  OR EXISTS(SELECT 1 FROM deletion_compatibility_attempts)
  OR EXISTS(SELECT 1 FROM deleted_accounts WHERE revocation_token IS NOT NULL
    OR revocation_claim_id IS NOT NULL OR revocation_claim_until_ms IS NOT NULL)
  OR EXISTS(SELECT 1 FROM deletion_revocations WHERE require_success=0)
  OR EXISTS(SELECT 1 FROM deletion_revocations r
    WHERE (r.revocation_claim_id IS NOT NULL OR r.revocation_claim_until_ms IS NOT NULL)
      AND NOT EXISTS(SELECT 1 FROM deletion_revocation_attempts a WHERE a.claim_id=r.revocation_claim_id
        AND a.account_id=r.account_id AND a.provider=r.provider))
)
BEGIN
  SELECT RAISE(ABORT,'oauth source has legacy revocations to drain first');
END;

--> statement-breakpoint
CREATE TRIGGER deletion_revocations_source_draining_insert BEFORE INSERT ON deletion_revocations
WHEN EXISTS(SELECT 1 FROM oauth_write_boundary WHERE id=1 AND phase='draining')
BEGIN
  SELECT RAISE(ABORT,'oauth source is draining');
END;
