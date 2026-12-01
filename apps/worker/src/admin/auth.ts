import { adminGoogleReauthCode } from "@tetraboard/protocol";
import { accountSessionIdentity, type AuthEnv } from "../adapters/account/auth";
export type AdminEnv = AuthEnv & { ADMIN_ACCOUNT_IDS?: string };
export function adminAccountIds(env: AdminEnv): string[] | null {
  if (env.ADMIN_ACCOUNT_IDS !== undefined) {
    try {
      const ids: unknown = JSON.parse(env.ADMIN_ACCOUNT_IDS);
      if (
        !Array.isArray(ids) ||
        !ids.length ||
        ids.length > 32 ||
        !ids.every(
          (id) => typeof id === "string" && id.length > 0 && id.length <= 200 && id.trim() === id,
        )
      )
        return null;
      return [...new Set(ids)];
    } catch {
      return null;
    }
  }
  return null;
}
export async function adminIdentity(request: Request, env: AdminEnv) {
  const ids = adminAccountIds(env);
  if (!ids) return { status: 503 as const, error: { message: "管理者の設定がありません。" } };
  try {
    const identity = await accountSessionIdentity(request, env);
    if (!identity) return { status: 401 as const, error: { message: "ログインしてください。" } };
    const { user, sessionId } = identity;
    if (!ids.includes(user.id))
      return { status: 403 as const, error: { message: "管理画面を利用する権限がありません。" } };
    const provider = await env.APP_DB.prepare(
      "SELECT loginProvider FROM session WHERE id=? AND userId=?",
    )
      .bind(sessionId, user.id)
      .first<string>("loginProvider");
    if (provider !== "google")
      return {
        status: 403 as const,
        error: {
          code: adminGoogleReauthCode,
          message: "管理画面にはGoogleでログインしてください。",
        },
      };
    return { status: 200 as const, user };
  } catch {
    return {
      status: 503 as const,
      error: { message: "ログイン状態を確認できません。時間をおいて再試行してください。" },
    };
  }
}
