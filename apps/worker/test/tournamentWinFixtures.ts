import { mergeGuestAccounts } from "../src/flows/guestRegistration/guestLink";

export function withWinRead(db: D1Database, sql: string, afterRead: () => Promise<void>) {
  async function observe<T>(pending: Promise<T>) {
    const result = await pending;
    await afterRead();
    return result;
  }
  return {
    prepare(query: string) {
      const statement = db.prepare(query);
      if (query !== sql) return statement;
      return {
        bind: (...values: unknown[]) => {
          const bound = statement.bind(...values);
          return {
            first: (column: string) => observe(bound.first(column)),
            all: () => observe(bound.all()),
          };
        },
      };
    },
  } as D1Database;
}

export async function pendingMerge(
  env: Env,
  guest: { id: string; name: string },
  targetId: string,
) {
  const db = env.APP_DB;
  const tokenHash = crypto.randomUUID(),
    state = crypto.randomUUID();
  const session = await db
    .prepare("SELECT id FROM session WHERE userId=?")
    .bind(targetId)
    .first<{ id: string }>();
  await db.batch([
    db
      .prepare("INSERT INTO guest_sessions(token_hash,account_id,expires_at_ms) VALUES(?,?,?)")
      .bind(tokenHash, guest.id, Date.now() + 60000),
    db
      .prepare(
        "INSERT INTO guest_oauth_flows(state,guest_id,guest_token_hash,provider,started_at_ms,expires_at_ms,target_id,target_session_id,is_new_target) VALUES(?,?,?,'google',?,?,?,?,0)",
      )
      .bind(state, guest.id, tokenHash, Date.now(), Date.now() + 60000, targetId, session!.id),
  ]);
  return () =>
    mergeGuestAccounts(env, {
      state,
      guest_id: guest.id,
      target_id: targetId,
      target_session_id: session!.id,
      name: guest.name,
      is_new_target: 0,
    });
}
