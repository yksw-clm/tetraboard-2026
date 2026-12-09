import { isLoginProvider } from "@tetraboard/context-account";
import type { Context } from "hono";
import {
  accountSessionIdentity,
  socialProviderConfigured,
  type AuthEnv,
} from "../adapters/account/auth";
import {
  callbackAuthorizationCode,
  createOAuthStage,
  sealLoginCredential,
  verifyLoginCredential,
} from "../adapters/account/loginProviderOAuth";
import { checkDeletionCredentials } from "../adapters/privacy/deletionCredentials";
import { challengeCookie, cookieValue, flowCookie } from "../adapters/privacy/deletionCookies";
import { D1DeletionProviderAuthorization } from "../adapters/privacy/deletionProviderAuthorization";
import { hasVerifiedDeletion } from "../adapters/privacy/deletionVerification";
import { digest } from "../crypto";

type AuthContext = Context<{ Bindings: AuthEnv }>;

async function readVerification(c: AuthContext) {
  const identity = await accountSessionIdentity(c.req.raw, c.env, { refresh: false });
  const flowId = cookieValue(c.req.raw, flowCookie);
  const challengeId = cookieValue(c.req.raw, challengeCookie);
  if (!identity || !flowId || !challengeId) return null;
  return { accountId: identity.user.id, sessionId: identity.sessionId, flowId, challengeId };
}

export async function startDeletionProviderAuthorization(c: AuthContext) {
  if (c.req.header("Origin") !== c.env.APP_ORIGIN) return c.body(null, 403);
  const proof = await readVerification(c);
  if (!proof || !(await hasVerifiedDeletion(c.env.APP_DB, proof, Date.now())))
    return c.json({ message: "登録した方法で再認証してください。" }, 403);
  const { invalidOriginal, additional } = await checkDeletionCredentials(c.env, proof);
  if (invalidOriginal) return c.json({ message: "登録した方法で再認証してください。" }, 403);
  if (!additional) return c.json({ message: "削除画面で認証状態を確認してください。" }, 409);
  if (!socialProviderConfigured(c.env, additional.provider))
    return c.json({ message: "再認可を開始できませんでした。" }, 503);

  const { url, write } = await createOAuthStage(c.env, additional.provider, "deletion");
  const store = new D1DeletionProviderAuthorization(c.env.APP_DB);
  if (!(await store.start(proof, additional, write, Date.now())))
    return c.json({ message: "削除画面で認証状態を確認してください。" }, 409);
  return c.json({ url: url.href });
}

// 追加連携とは別の state を使い、専用コールバックURLだけを共有します。
export function isDeletionProviderState(state: string | null) {
  return state?.startsWith("deletion.") ?? false;
}

function returnToDeletion(c: AuthContext, error?: "cancelled" | "restart" | "unavailable") {
  return c.redirect(`/account/deletion${error ? `?providerReauth=${error}` : ""}`, 303);
}

export async function handleDeletionProviderCallback(
  c: AuthContext,
  provider: string,
  params: URLSearchParams,
) {
  try {
    const state = params.get("state");
    if (
      !isLoginProvider(provider) ||
      !state ||
      !/^deletion\.[a-f0-9]{64}$/.test(state) ||
      params.getAll("state").length !== 1
    )
      return returnToDeletion(c, "restart");
    const proof = await readVerification(c);
    if (!proof) return returnToDeletion(c, "restart");
    const store = new D1DeletionProviderAuthorization(c.env.APP_DB);
    const attempt = await store.claim(proof, await digest(state), provider, Date.now());
    if (!attempt) return returnToDeletion(c, "restart");
    let needsCleanup = true;
    try {
      if (params.has("error"))
        return returnToDeletion(
          c,
          params.get("error") === "access_denied" ? "cancelled" : "unavailable",
        );
      const code = callbackAuthorizationCode(params, provider);
      if (!code) return returnToDeletion(c, "restart");
      const credential = await verifyLoginCredential(
        c.env,
        provider,
        code,
        attempt.code_verifier,
        attempt.nonce,
      );
      if (!credential) return returnToDeletion(c, "unavailable");
      if (credential.subject !== attempt.subject) return returnToDeletion(c, "restart");
      const sealed = await sealLoginCredential(c.env, credential);
      if (!sealed.accessTokenExpiresAt) return returnToDeletion(c, "unavailable");
      const saved = await store.saveCredential(
        proof,
        attempt.id,
        sealed.accessToken,
        sealed.accessTokenExpiresAt,
        Date.now(),
      );
      needsCleanup = false;
      return returnToDeletion(c, saved ? undefined : "restart");
    } finally {
      try {
        if (needsCleanup) await store.discard(attempt.id);
      } catch {
        // 使用済みのstateを再利用できないまま、期限後に定期処理で回収します。
        console.warn("Deletion provider authorization cleanup will be retried");
      }
    }
  } catch {
    return returnToDeletion(c, "unavailable");
  }
}
