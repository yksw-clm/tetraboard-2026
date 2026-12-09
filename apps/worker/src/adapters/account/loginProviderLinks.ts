import { newOAuthWritesOpen, oauthStartedAfterOpen } from "./oauthWriteBoundary";
import {
  isLoginProvider,
  loginProviderBlocker,
  loginProviders,
  resolveLoginProviderConflict,
  type LoginProvider,
  type LoginProviderLinkResult,
} from "@tetraboard/context-account";
import { accountNotDeletedSql } from "../../db/deletionGuard";
import { oauthCredentialProvidersSql } from "../../db/oauthCredentialProviders";
import { oauthDatabaseNow, providerAuthorizationLifetimeMs } from "./providerAuthorizationClock";
import {
  providerAuthorizationOrderSql,
  newProviderAuthorizationSql,
  providerNotHeldSql,
  pruneProviderRelease,
} from "./providerDeletionHold";
import { activeGuestMergeSql } from "./guestLinks";
import { sessionExpiryMsSql } from "./sessionExpiry";
import { type OAuthStageWrite, type sealLoginCredential } from "./loginProviderOAuth";

type LinkIdentity = { userId: string; sessionId: string };
type SourceCredential = { id: string; providerId: LoginProvider; accountId: string };
type TargetConflict = { owner: string | null; hasProvider: number; held: number };
type StartStage = "source" | "target";
type Stage = StartStage | "proving" | "finishing";
export type LinkFlow = {
  id: string;
  user_id: string;
  session_id: string;
  source_provider: LoginProvider;
  source_subject: string;
  target_provider: LoginProvider;
  stage: Stage;
  expires_at_ms: number;
  binding_hash: string;
  code_verifier: string | null;
  nonce: string | null;
};

// D1 の処理待ち中に期限を越えた手続きも確定させません。
const nowInD1 = "MAX(?3,CAST(unixepoch('now','subsec')*1000 AS INTEGER))";
const pendingGuestMerge = `EXISTS(SELECT 1 ${activeGuestMergeSql("u.id", "s.id", nowInD1)})`;
const registeredSession = `u.id=?1 AND s.id=?2 AND s.userId=u.id
  AND ${sessionExpiryMsSql("s.expiresAt")}>${nowInD1}
  AND COALESCE(u.isAnonymous,0)=0 AND ${accountNotDeletedSql("u.id")}`;
const readySession = `EXISTS(SELECT 1 FROM user u JOIN session s ON s.userId=u.id
  WHERE ${registeredSession} AND u.profileCompleted=1 AND NOT ${pendingGuestMerge})`;
const currentSource = `EXISTS(SELECT 1 FROM account a WHERE a.id=source_id AND a.userId=user_id
  AND a.providerId=source_provider AND a.accountId=source_subject AND a.addedLoginProvider=0)`;
const activeFlow = `user_id=?1 AND session_id=?2 AND expires_at_ms>${nowInD1}
  AND started_at_ms IS NOT NULL AND ${readySession} AND ${currentSource}`;

export class D1LoginProviderLinks {
  constructor(
    private readonly db: D1Database,
    private readonly databaseId: string | undefined,
  ) {}

  async readBlocker({ userId, sessionId }: LinkIdentity, now: number) {
    const row = await this.db
      .prepare(`SELECT u.profileCompleted, ${pendingGuestMerge} AS pending FROM user u
        JOIN session s ON s.userId=u.id WHERE ${registeredSession}`)
      .bind(userId, sessionId, now)
      .first<{ profileCompleted: number | null; pending: number }>();
    return row
      ? loginProviderBlocker(Boolean(row.profileCompleted), Boolean(row.pending))
      : "unauthorized";
  }

  async readProviders(userId: string) {
    const { results } = await this.db
      .prepare(`SELECT id, providerId, accountId, addedLoginProvider FROM account WHERE userId=?
        AND providerId IN (${oauthCredentialProvidersSql})`)
      .bind(userId)
      .all<SourceCredential & { addedLoginProvider: number }>();
    const source = results.filter((row) => row.addedLoginProvider === 0);
    return {
      providers: loginProviders.filter((provider) =>
        results.some((row) => row.providerId === provider),
      ),
      source: source.length === 1 ? source[0] : null,
    };
  }

  async allowStart(userId: string, now: number, window: number) {
    const key = `login-provider-link:${userId}`;
    const count = await this.db
      .prepare(`INSERT INTO rateLimit(id,key,count,lastRequest) VALUES(?1,?1,1,?2)
        ON CONFLICT(key) DO UPDATE SET
          count=CASE WHEN lastRequest<=?3 THEN 1 ELSE count+1 END,
          lastRequest=CASE WHEN lastRequest<=?3 THEN ?2 ELSE lastRequest END RETURNING count`)
      .bind(key, now, now - window)
      .first<number>("count");
    return count !== null && count <= 5;
  }

  async start(
    { userId, sessionId }: LinkIdentity,
    source: SourceCredential,
    target: LoginProvider,
    flow: { id: string; bindingHash: string; stage: StartStage } & OAuthStageWrite,
    now: number,
  ) {
    const row = await this.db
      .prepare(`INSERT INTO login_provider_links(
        id,user_id,session_id,source_id,source_provider,source_subject,target_provider,
        stage,started_at_ms,expires_at_ms,binding_hash,state_hash,code_verifier,nonce)
      SELECT ?4,?1,?2,a.id,a.providerId,a.accountId,?8,?13,${oauthDatabaseNow},${oauthDatabaseNow}+${providerAuthorizationLifetimeMs},?9,?10,?11,?12
      FROM account a WHERE a.id=?5 AND a.userId=?1 AND a.providerId=?6 AND a.accountId=?7
        AND a.addedLoginProvider=0 AND ${readySession} AND ${newOAuthWritesOpen(this.databaseId)}
        AND NOT EXISTS(SELECT 1 FROM account WHERE userId=?1 AND providerId=?8)
      RETURNING id`)
      .bind(
        userId,
        sessionId,
        now,
        flow.id,
        source.id,
        source.providerId,
        source.accountId,
        target,
        flow.bindingHash,
        flow.stateHash,
        flow.codeVerifier,
        flow.nonce,
        flow.stage,
      )
      .first();
    return Boolean(row);
  }

  async findStage({ userId, sessionId }: LinkIdentity, stateHash: string, now: number) {
    const flow = await this.db
      .prepare(`SELECT id,user_id,session_id,source_provider,source_subject,target_provider,stage,
        expires_at_ms,binding_hash,code_verifier,nonce FROM login_provider_links
        WHERE state_hash=?4 AND ${activeFlow}`)
      .bind(userId, sessionId, now, stateHash)
      .first<LinkFlow>();
    return flow && isLoginProvider(flow.source_provider) && isLoginProvider(flow.target_provider)
      ? flow
      : null;
  }

  async claimStage(flow: LinkFlow, stateHash: string, now: number) {
    const row = await this.db
      .prepare(`UPDATE login_provider_links SET stage=?6,state_hash=NULL,code_verifier=NULL,nonce=NULL
        WHERE id=?4 AND state_hash=?5 AND stage=?7 AND ${activeFlow} RETURNING id`)
      .bind(
        flow.user_id,
        flow.session_id,
        now,
        flow.id,
        stateHash,
        flow.stage === "source" ? "proving" : "finishing",
        flow.stage,
      )
      .first();
    return Boolean(row);
  }

  async advance(flow: LinkFlow, stage: OAuthStageWrite & { bindingHash: string }, now: number) {
    const row = await this.db
      .prepare(`UPDATE login_provider_links SET stage='target',state_hash=?5,code_verifier=?6,nonce=?7,binding_hash=?8
        WHERE id=?4 AND stage='proving' AND ${activeFlow} RETURNING id`)
      .bind(
        flow.user_id,
        flow.session_id,
        now,
        flow.id,
        stage.stateHash,
        stage.codeVerifier,
        stage.nonce,
        stage.bindingHash,
      )
      .first();
    return Boolean(row);
  }

  async finish(
    flow: LinkFlow,
    credential: Awaited<ReturnType<typeof sealLoginCredential>> & { subjectHash: string },
    now: number,
  ): Promise<LoginProviderLinkResult> {
    const active = `id=?4 AND stage='finishing' AND target_provider=?5 AND ${activeFlow}`;
    const started = "login_provider_links.started_at_ms";
    const timestamp = new Date(now).toISOString();
    // 一意制約の候補にだけ DO NOTHING を使い、書き込み障害は呼び出し元へ返します。
    const [insert, conflict] = await this.db.batch<TargetConflict>([
      this.db
        .prepare(`INSERT INTO account(
          id,accountId,providerId,userId,accessToken,accessTokenExpiresAt,scope,createdAt,updatedAt,addedLoginProvider,oauth_write_started_at_ms)
        SELECT ?6,?7,?5,?1,?8,?9,?10,?11,?11,1,started_at_ms FROM login_provider_links WHERE ${active} AND ${newProviderAuthorizationSql("?5", "?12", started, this.databaseId)}
        ON CONFLICT(providerId,accountId) DO NOTHING
        ON CONFLICT(userId,providerId) WHERE "providerId" IN (${oauthCredentialProvidersSql}) DO NOTHING RETURNING id`)
        .bind(
          flow.user_id,
          flow.session_id,
          now,
          flow.id,
          credential.provider,
          crypto.randomUUID(),
          credential.subject,
          credential.accessToken,
          credential.accessTokenExpiresAt,
          credential.scope,
          timestamp,
          credential.subjectHash,
        ),
      this.db
        .prepare(`SELECT
          (SELECT userId FROM account WHERE providerId=?5 AND accountId=?6) AS owner,
          EXISTS(SELECT 1 FROM account WHERE userId=?1 AND providerId=?5) AS hasProvider,
          NOT ${providerNotHeldSql("?5", "?7")} AS held
        FROM login_provider_links WHERE ${active}
          AND ${oauthStartedAfterOpen(started, this.databaseId)}
          AND ${providerAuthorizationOrderSql("?5", "?7", started)}`)
        .bind(
          flow.user_id,
          flow.session_id,
          now,
          flow.id,
          credential.provider,
          credential.subject,
          credential.subjectHash,
        ),
      this.db
        .prepare("DELETE FROM login_provider_links WHERE id=? AND stage='finishing'")
        .bind(flow.id),
      pruneProviderRelease(this.db, credential.provider, credential.subjectHash),
    ]);
    if (insert.results.length === 1) return "linked";
    const result = conflict.results[0];
    if (result?.held) return "unavailable";
    return result
      ? resolveLoginProviderConflict(flow.user_id, result.owner, Boolean(result.hasProvider))
      : "restart";
  }

  async discardClaimed(flow: LinkFlow) {
    await this.db
      .prepare("DELETE FROM login_provider_links WHERE id=? AND stage=?")
      .bind(flow.id, flow.stage === "source" ? "proving" : "finishing")
      .run();
  }
}
