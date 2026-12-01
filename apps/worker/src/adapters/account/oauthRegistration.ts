import type {
  Account,
  BetterAuthOptions,
  DBAdapter,
  DBTransactionAdapter,
  User,
} from "better-auth";
import type { AuthEnv } from "./auth";
import { providerDeletionHash, providerNotHeldSql } from "./providerDeletionHold";
import { prepareFenceAbort } from "../../db/fenceAbort";

type RegistrationUser = User & { profileCompleted: boolean };

function userInsert(db: D1Database, user: RegistrationUser) {
  return db
    .prepare(`INSERT INTO user
      (id,name,email,emailVerified,image,createdAt,updatedAt,profileCompleted)
    VALUES(?,?,?,?,?,?,?,?)`)
    .bind(
      user.id,
      user.name,
      user.email,
      Number(user.emailVerified === true),
      user.image ?? null,
      user.createdAt.toISOString(),
      user.updatedAt.toISOString(),
      Number(user.profileCompleted),
    );
}

function accountInsert(db: D1Database, account: Account, subjectHash: string) {
  return db
    .prepare(`INSERT INTO account
      (id,accountId,providerId,userId,accessToken,accessTokenExpiresAt,scope,createdAt,updatedAt)
    SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9 WHERE ${providerNotHeldSql("?3", "?10")}`)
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
      const hold = await providerDeletionHash(env, account.providerId, account.accountId);
      await db.batch([
        userInsert(db, user),
        accountInsert(db, account, hold),
        prepareFenceAbort(db, { when: "changes()<>1", code: "incomplete oauth registration" }),
      ]);
      return result;
    });
}
