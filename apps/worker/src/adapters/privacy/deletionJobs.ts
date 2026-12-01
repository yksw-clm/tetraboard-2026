import { deletionWritesAvailable } from "../account/oauthWriteBoundary";
import type {
  DeletionJob,
  DeletionJobStore,
  DeletionRevocation,
  DeletionRevocationClaim,
  DeletionRevocationResult,
} from "@tetraboard/context-privacy";
import { deletionGuard } from "../../db/deletionGuard";
import { releaseProviderHoldStatements } from "./deletionProviderHolds";
import { roomDeletionQuery } from "./roomDeletionQuery";
import { minimumRevocationClaimToSendMs, revocationClaimLifetimeMs } from "./revocationTiming";

const revocationDatabaseNow = "MAX(?5,CAST(unixepoch('now','subsec')*1000 AS INTEGER))";

export async function readRoomDeletionAccounts(db: D1Database, roomId: string) {
  const pending = await db.prepare(roomDeletionQuery).bind(roomId).all<{ account_id: string }>();
  return pending.results.map((row) => row.account_id);
}

export async function finishRoomDeletion(db: D1Database, roomId: string, accountId: string) {
  await db
    .prepare("DELETE FROM deletion_rooms WHERE room_id=? AND account_id=?")
    .bind(roomId, accountId)
    .run();
}

export class D1DeletionJobs implements DeletionJobStore {
  constructor(
    private readonly db: D1Database,
    private readonly accountId?: string,
    private readonly databaseId?: string,
  ) {}

  async readJobs(limit: number): Promise<DeletionJob[]> {
    const statement = this.db.prepare(
      `SELECT id,avatar_key FROM deleted_accounts WHERE completed_at_ms IS NULL AND ${deletionWritesAvailable(this.databaseId)}
        ${this.accountId === undefined ? "" : "AND id=?"}
        ORDER BY last_attempted_at_ms,requested_at_ms LIMIT ${limit}`,
    );
    const jobs = await (
      this.accountId === undefined ? statement : statement.bind(this.accountId)
    ).all<{ id: string; avatar_key: string | null }>();
    return jobs.results.map((job) => ({
      id: job.id,
      avatarKey: job.avatar_key,
    }));
  }

  async recordAttempt(accountId: string, now: number) {
    await this.db
      .prepare("UPDATE deleted_accounts SET last_attempted_at_ms=? WHERE id=?")
      .bind(now, accountId)
      .run();
  }

  async hasRecentAvatarUpload(accountId: string, startedAfter: number) {
    return Boolean(
      await this.db
        .prepare(
          "SELECT 1 FROM privacy_avatar_uploads WHERE account_id=? AND started_at_ms>? LIMIT 1",
        )
        .bind(accountId, startedAfter)
        .first(),
    );
  }

  async readRooms(accountId: string, limit: number) {
    const rooms = await this.db
      .prepare(`SELECT room_id FROM deletion_rooms WHERE account_id=? LIMIT ${limit}`)
      .bind(accountId)
      .all<{ room_id: string }>();
    return rooms.results.map((row) => row.room_id);
  }

  async finishRoom(accountId: string, roomId: string) {
    await this.db
      .prepare("DELETE FROM deletion_rooms WHERE account_id=? AND room_id=?")
      .bind(accountId, roomId)
      .run();
  }

  async hasPendingRooms(accountId: string) {
    return Boolean(
      await this.db
        .prepare("SELECT 1 FROM deletion_rooms WHERE account_id=? LIMIT 1")
        .bind(accountId)
        .first(),
    );
  }

  async readRevocations(accountId: string): Promise<DeletionRevocation[]> {
    const { results } = await this.db
      .prepare(`SELECT provider,token,0 AS legacy,require_success,revocation_confirmed FROM deletion_revocations WHERE account_id=?1
        UNION ALL SELECT provider,revocation_token,1,0,0 FROM deleted_accounts
        WHERE id=?1 AND revocation_token IS NOT NULL`)
      .bind(accountId)
      .all<{
        provider: string | null;
        token: string;
        legacy: number;
        require_success: number;
        revocation_confirmed: number;
      }>();
    return results.map((row) => ({
      provider: row.provider,
      token: row.token,
      legacy: Boolean(row.legacy),
      requireSuccess: Boolean(row.require_success),
      confirmed: Boolean(row.revocation_confirmed),
    }));
  }

  claimRevocation(accountId: string, revoke: DeletionRevocation, now: number) {
    const row = revoke.legacy ? "deleted_accounts" : "deletion_revocations";
    const credential = revoke.legacy
      ? "id=?1 AND revocation_token=?3"
      : "account_id=?1 AND token=?3 AND revocation_confirmed=0";
    return this.db
      .prepare(`UPDATE ${row} SET revocation_claim_id=?4,
        revocation_claim_until_ms=${revocationDatabaseNow}+${revocationClaimLifetimeMs}
      WHERE ${credential} AND provider IS ?2 AND ${deletionWritesAvailable(this.databaseId)}
        AND (revocation_claim_until_ms IS NULL OR revocation_claim_until_ms<=${revocationDatabaseNow})
        AND EXISTS(SELECT 1 FROM deleted_accounts WHERE id=?1 AND completed_at_ms IS NULL)
        AND EXISTS(SELECT 1 FROM deletion_provider_holds WHERE account_id=?1 AND provider=?2)
      RETURNING revocation_claim_id AS id,revocation_claim_until_ms AS expiresAtMs`)
      .bind(accountId, revoke.provider, revoke.token, crypto.randomUUID(), now)
      .first<DeletionRevocationClaim>();
  }

  async markRevocationSending(
    accountId: string,
    revoke: DeletionRevocation,
    claim: DeletionRevocationClaim,
    now: number,
  ) {
    if (!revoke.requireSuccess)
      return Boolean(
        await this.db.prepare(`SELECT 1 WHERE ${deletionWritesAvailable(this.databaseId)}`).first(),
      );
    const result = await this.db
      .prepare(`INSERT INTO deletion_revocation_attempts(claim_id,account_id,provider)
      SELECT ?4,account_id,provider FROM deletion_revocations
      WHERE account_id=?1 AND provider=?2 AND token=?3 AND revocation_claim_id=?4
        AND revocation_confirmed=0 AND ${deletionWritesAvailable(this.databaseId)}
        AND revocation_claim_until_ms>=${revocationDatabaseNow}+${minimumRevocationClaimToSendMs}
      ON CONFLICT(claim_id) DO NOTHING`)
      .bind(accountId, revoke.provider, revoke.token, claim.id, now)
      .run();
    return result.meta.changes === 1;
  }

  async recordRevocationResult(
    accountId: string,
    revoke: DeletionRevocation,
    claim: DeletionRevocationClaim,
    result: DeletionRevocationResult,
    now: number,
  ) {
    if (result === "uncertain") return false;
    if (!revoke.requireSuccess) {
      if (result === "success") return this.clearCompatibilityToken(accountId, revoke, claim, now);
      const table = revoke.legacy ? "deleted_accounts" : "deletion_revocations";
      const idColumn = revoke.legacy ? "id" : "account_id";
      await this.db
        .prepare(`UPDATE ${table} SET revocation_claim_id=NULL,revocation_claim_until_ms=NULL
        WHERE ${idColumn}=? AND provider IS ? AND revocation_claim_id=?`)
        .bind(accountId, revoke.provider, claim.id)
        .run();
      return false;
    }

    // 遅れて返った応答は自身の送信記録にだけ対応付けます。
    const statements = [
      ...(result === "success"
        ? [
            this.db
              .prepare(`UPDATE deletion_revocations
        SET revocation_confirmed=1,token=''
        WHERE account_id=?1 AND provider=?2 AND EXISTS(SELECT 1 FROM deletion_revocation_attempts
          WHERE account_id=?1 AND provider=?2 AND claim_id=?3)`)
              .bind(accountId, revoke.provider, claim.id),
          ]
        : []),
      this.db
        .prepare(
          "DELETE FROM deletion_revocation_attempts WHERE account_id=? AND provider=? AND claim_id=?",
        )
        .bind(accountId, revoke.provider, claim.id),
      this.db
        .prepare(`UPDATE deletion_revocations SET revocation_claim_id=NULL,revocation_claim_until_ms=NULL
        WHERE account_id=? AND provider=? AND revocation_claim_id=?`)
        .bind(accountId, revoke.provider, claim.id),
      ...this.releaseConfirmedStatements(accountId, revoke, now),
    ];
    const results = await this.db.batch(statements);
    return results.at(-3)?.meta.changes === 1;
  }

  async releaseConfirmedRevocation(accountId: string, revoke: DeletionRevocation, now: number) {
    const [deleted] = await this.db.batch(this.releaseConfirmedStatements(accountId, revoke, now));
    return deleted.meta.changes === 1;
  }

  private releaseConfirmedStatements(accountId: string, revoke: DeletionRevocation, now: number) {
    const current = "MAX(?3,CAST(unixepoch('now','subsec')*1000 AS INTEGER))";
    return [
      this.db
        .prepare(`DELETE FROM deletion_revocations
        WHERE account_id=?1 AND provider=?2 AND revocation_confirmed=1
          AND EXISTS(SELECT 1 FROM deletion_provider_holds WHERE account_id=?1 AND provider=?2)
          AND (revocation_claim_until_ms IS NULL OR revocation_claim_until_ms<=${current})
          AND NOT EXISTS(SELECT 1 FROM deletion_revocation_attempts WHERE account_id=?1 AND provider=?2)`)
        .bind(accountId, revoke.provider, now),
      ...releaseProviderHoldStatements(this.db, accountId, revoke.provider),
    ];
  }

  private async clearCompatibilityToken(
    accountId: string,
    revoke: DeletionRevocation,
    claim: DeletionRevocationClaim,
    now: number,
  ) {
    const owned = `provider IS ?2 AND revocation_claim_id=?4
      AND revocation_claim_until_ms>${revocationDatabaseNow}`;
    const statement = revoke.legacy
      ? this.db.prepare(`UPDATE deleted_accounts SET provider=NULL,revocation_token=NULL,
          revocation_claim_id=NULL,revocation_claim_until_ms=NULL
        WHERE id=?1 AND revocation_token=?3 AND ${owned} RETURNING 1 AS changed`)
      : this.db.prepare(
          `DELETE FROM deletion_revocations WHERE account_id=?1 AND token=?3 AND ${owned} RETURNING 1 AS changed`,
        );
    const [result] = await this.db.batch([
      statement.bind(accountId, revoke.provider, revoke.token, claim.id, now),
      ...releaseProviderHoldStatements(this.db, accountId, revoke.provider),
    ]);
    return result.results.length === 1;
  }

  async clearAvatarKey(accountId: string, avatarKey: string) {
    await this.db
      .prepare("UPDATE deleted_accounts SET avatar_key=NULL WHERE id=? AND avatar_key=?")
      .bind(accountId, avatarKey)
      .run();
  }

  async completeJob(accountId: string, now: number) {
    // 画像を削除した後に別の処理が予約を追加した場合は、次回の処理対象に残します。
    await this.db
      .prepare(`UPDATE deleted_accounts SET completed_at_ms=?2,avatar_key=NULL,provider=NULL,revocation_token=NULL
        WHERE id=?1 AND completed_at_ms IS NULL AND revocation_token IS NULL AND revocation_claim_id IS NULL
          AND NOT EXISTS(SELECT 1 FROM deletion_revocations WHERE account_id=?1)
          AND NOT EXISTS(SELECT 1 FROM deletion_provider_holds WHERE account_id=?1)
          AND NOT EXISTS(SELECT 1 FROM deletion_rooms WHERE account_id=?1)
          AND NOT EXISTS(SELECT 1 FROM deletion_images WHERE account_id=?1)`)
      .bind(accountId, now)
      .run();
  }
}

export async function queuePendingDeletionImage(db: D1Database, accountId: string, key: string) {
  const guard = deletionGuard({ accountId });
  await db
    .prepare(`INSERT OR IGNORE INTO deletion_images SELECT ?1,?2 WHERE ${guard.sql}`)
    .bind(...guard.params(key))
    .run();
}

export async function deletePrivacyImages(db: D1Database, bucket: R2Bucket, accountId: string) {
  const images = await db
    .prepare("SELECT key FROM deletion_images WHERE account_id=?")
    .bind(accountId)
    .all<{ key: string }>();
  for (const image of images.results) {
    await bucket.delete(image.key);
    await db
      .prepare("DELETE FROM deletion_images WHERE account_id=? AND key=?")
      .bind(accountId, image.key)
      .run();
  }
}
