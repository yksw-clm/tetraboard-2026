import { existingOAuthWritesAvailable } from "./oauthWriteBoundary";
import { oauthDatabaseNow } from "./providerAuthorizationClock";
import type {
  Account,
  BetterAuthOptions,
  DBAdapter,
  DBTransactionAdapter,
  User,
} from "better-auth";
import { getOAuthState } from "better-auth/api";
import { isLoginProvider } from "@tetraboard/context-account";
import { unsealToken } from "./authTokens";
import { providerAccessSubject } from "./providerAccessIdentity";
import type { AuthEnv } from "./auth";
import {
  currentProviderReleasesSql,
  newProviderAuthorizationSql,
  providerAuthorizationSql,
  providerDeletionHash,
  providerNotHeldSql,
  pruneProviderRelease,
} from "./providerDeletionHold";
import { prepareFenceAbort } from "../../db/fenceAbort";

type RegistrationUser = User & { profileCompleted: boolean };

function userInsert(db: D1Database, user: RegistrationUser, startedAt: number) {
  return db
    .prepare(`INSERT INTO user
      (id,name,email,emailVerified,image,createdAt,updatedAt,profileCompleted,oauth_write_started_at_ms)
    VALUES(?,?,?,?,?,?,?,?,?)`)
    .bind(
      user.id,
      user.name,
      user.email,
      Number(user.emailVerified === true),
      user.image ?? null,
      user.createdAt.toISOString(),
      user.updatedAt.toISOString(),
      Number(user.profileCompleted),
      startedAt,
    );
}

function accountInsert(
  db: D1Database,
  account: Account,
  subjectHash: string,
  startedAt: number,
  databaseId: string | undefined,
) {
  return db
    .prepare(`INSERT INTO account
      (id,accountId,providerId,userId,accessToken,accessTokenExpiresAt,scope,createdAt,updatedAt,oauth_write_started_at_ms)
    SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?11 WHERE ${newProviderAuthorizationSql("?3", "?10", "?11", databaseId)}`)
    .bind(
      account.id,
      account.accountId,
      account.providerId,
      account.userId,
      account.accessToken ?? null,
      account.accessTokenExpiresAt?.toISOString() ?? null,
      account.scope ?? null,
      account.createdAt.toISOString(),
      account.updatedAt.toISOString(),
      subjectHash,
      startedAt,
    );
}

function missingAccount(): never {
  throw new Error("Incomplete OAuth registration transaction");
}

// D1 の標準アダプターは対話型トランザクションに対応しません。
// 固定版の通常 OAuth callback が同じトランザクションで作るユーザーと資格を D1 batch で保存します。
export function useAtomicOAuthRegistration<Options extends BetterAuthOptions>(
  adapter: DBAdapter<Options>,
  env: AuthEnv,
  generateId: (options: { model: "user" | "account" }) => string | false,
) {
  const db = env.APP_DB;
  const original = adapter.transaction.bind(adapter);
  adapter.transaction = (callback) =>
    original(async (transaction) => {
      let user: RegistrationUser | undefined;
      let account: Account | undefined;
      const create: DBTransactionAdapter<Options>["create"] = async (input) => {
        const { model, data, select, forceAllowId } = input;
        if (model !== "user" && model !== "account") {
          if (user) return missingAccount();
          return transaction.create(input);
        }
        const id =
          forceAllowId && "id" in data && typeof data.id === "string"
            ? data.id
            : generateId({ model });
        if (!id || select) return missingAccount();
        const row: Record<string, unknown> = { ...data, id };
        if (model === "user" && !user) {
          user = {
            ...row,
            emailVerified: row.emailVerified === true,
            profileCompleted: false,
          } as unknown as RegistrationUser;
          return user as never;
        }
        if (model === "account" && user && !account) {
          const credential = row as unknown as Account;
          if (credential.userId !== user.id) return missingAccount();
          account = credential;
          return account as never;
        }
        if (model === "account" && !user) return transaction.create(input);
        return missingAccount();
      };
      const result = await callback({ ...transaction, create });
      if (!user) return result;
      if (!account) return missingAccount();
      const startedAt = (await getOAuthState())?.serverContext?.startedAt;
      if (typeof startedAt !== "number" || !(await checkNewCredential(env, account)))
        throw new Error("OAuth registration must be restarted");
      const hold = await providerDeletionHash(env, account.providerId, account.accountId);
      await db.batch([
        userInsert(db, user, startedAt),
        accountInsert(db, account, hold, startedAt, env.OAUTH_WRITE_DB_ID),
        prepareFenceAbort(db, { when: "changes()<>1", code: "incomplete oauth registration" }),
        pruneProviderRelease(db, account.providerId, hold),
      ]);
      return result;
    });
}

async function checkNewCredential(env: AuthEnv, account: Account) {
  if (!isLoginProvider(account.providerId) || !account.accessToken) return false;
  // Discord と X は通常 callback で同じアクセストークンによる本人確認を済ませています。
  if (account.providerId !== "google") return true;
  const token = await unsealToken(env, account.accessToken);
  return (await providerAccessSubject("google", token)) === account.accountId;
}

export async function canUpdateOAuthAccount(env: AuthEnv, accountId: string) {
  const state = await getOAuthState();
  if (!state) return false;
  const db = env.APP_DB;
  const account = await db
    .prepare("SELECT providerId,accountId FROM account WHERE id=?")
    .bind(accountId)
    .first<{ providerId: string; accountId: string }>();
  if (!account || !isLoginProvider(account.providerId)) return false;
  const hash = await providerDeletionHash(env, account.providerId, account.accountId);
  const startedAt = state.serverContext?.startedAt;
  // 配信前に作られた状態は、準備中かつ期限内で、解除履歴のない既存アカウントだけで通します。
  const allowed =
    typeof startedAt === "number"
      ? providerAuthorizationSql("?1", "?2", "?4")
      : `${providerNotHeldSql("?1", "?2")} AND NOT EXISTS(${currentProviderReleasesSql("?1", "?2")})`;
  const params = [account.providerId, hash, state.expiresAt];
  if (typeof startedAt === "number") params.push(startedAt);
  return Boolean(
    await db
      .prepare(
        `SELECT 1 WHERE ?3>${oauthDatabaseNow} AND ${existingOAuthWritesAvailable(env.OAUTH_WRITE_DB_ID, typeof startedAt === "number" ? "?4" : "NULL")} AND ${allowed}`,
      )
      .bind(...params)
      .first(),
  );
}
