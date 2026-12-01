import type { LoginProvider } from "@tetraboard/context-account";
import type { OAuthStageWrite } from "../account/loginProviderOAuth";
import type { DeletionCredential } from "./deletionCredentials";
import {
  deletionDatabaseNow,
  deletionVerificationParams,
  verifiedDeletionSql,
  type DeletionVerification,
} from "./deletionVerification";

interface ClaimedAuthorization {
  id: string;
  subject: string;
  code_verifier: string;
  nonce: string | null;
}

export class D1DeletionProviderAuthorization {
  constructor(private readonly db: D1Database) {}

  async hasPending(proof: DeletionVerification, credential: DeletionCredential, now: number) {
    const row = await this.db
      .prepare(`SELECT 1 FROM deletion_provider_authorizations
      WHERE challenge_id=?4 AND flow_id=?3 AND session_id=?2
        AND credential_id=?6 AND provider=?7 AND subject=?8
        AND expires_at_ms>${deletionDatabaseNow} AND ${verifiedDeletionSql}`)
      .bind(
        ...deletionVerificationParams(proof, now),
        credential.id,
        credential.provider,
        credential.subject,
      )
      .first();
    return Boolean(row);
  }

  async start(
    proof: DeletionVerification,
    added: DeletionCredential,
    stage: OAuthStageWrite,
    now: number,
  ) {
    const inserted = await this.db
      .prepare(`INSERT INTO deletion_provider_authorizations
      (id,challenge_id,flow_id,session_id,credential_id,provider,subject,state_hash,code_verifier,nonce,expires_at_ms)
      SELECT ?6,?4,?3,?2,a.id,a.providerId,a.accountId,?10,?11,?12,c.expires_at_ms
      FROM account a JOIN deletion_challenges c ON c.id=?4
      WHERE a.userId=?1 AND a.id=?7 AND a.providerId=?8 AND a.accountId=?9
        AND a.addedLoginProvider=1 AND ${verifiedDeletionSql}
      ON CONFLICT(challenge_id) DO UPDATE SET
        id=excluded.id,flow_id=excluded.flow_id,session_id=excluded.session_id,
        credential_id=excluded.credential_id,provider=excluded.provider,subject=excluded.subject,
        state_hash=excluded.state_hash,code_verifier=excluded.code_verifier,nonce=excluded.nonce,
        expires_at_ms=excluded.expires_at_ms
      RETURNING id`)
      .bind(
        ...deletionVerificationParams(proof, now),
        crypto.randomUUID(),
        added.id,
        added.provider,
        added.subject,
        stage.stateHash,
        stage.codeVerifier,
        stage.nonce,
      )
      .first();
    return Boolean(inserted);
  }

  claim(proof: DeletionVerification, stateHash: string, provider: LoginProvider, now: number) {
    return this.db
      .prepare(`UPDATE deletion_provider_authorizations SET state_hash=NULL
      WHERE state_hash=?6 AND provider=?7 AND session_id=?2 AND flow_id=?3 AND challenge_id=?4
        AND expires_at_ms>${deletionDatabaseNow} AND ${verifiedDeletionSql}
      RETURNING id,subject,code_verifier,nonce`)
      .bind(...deletionVerificationParams(proof, now), stateHash, provider)
      .first<ClaimedAuthorization>();
  }

  async saveCredential(
    proof: DeletionVerification,
    attemptId: string,
    token: string,
    expires: string,
    now: number,
  ) {
    const expiresMs = Date.parse(expires);
    const [updated] = await this.db.batch([
      this.db
        .prepare(`UPDATE account SET accessToken=?7,accessTokenExpiresAt=?8,
        refreshToken=NULL,idToken=NULL,updatedAt=?9
      WHERE userId=?1 AND addedLoginProvider=1 AND ?10>${deletionDatabaseNow} AND ${verifiedDeletionSql}
        AND EXISTS(SELECT 1 FROM deletion_provider_authorizations
          WHERE id=?6 AND state_hash IS NULL AND session_id=?2 AND flow_id=?3 AND challenge_id=?4
            AND credential_id=account.id AND subject=account.accountId AND provider=account.providerId
            AND expires_at_ms>${deletionDatabaseNow})
      RETURNING id`)
        .bind(
          ...deletionVerificationParams(proof, now),
          attemptId,
          token,
          expires,
          new Date(now).toISOString(),
          expiresMs,
        ),
      this.deleteAttempt(attemptId),
    ]);
    return updated.results.length === 1;
  }

  async discard(id: string) {
    await this.deleteAttempt(id).run();
  }

  private deleteAttempt(id: string) {
    return this.db.prepare("DELETE FROM deletion_provider_authorizations WHERE id=?").bind(id);
  }
}
