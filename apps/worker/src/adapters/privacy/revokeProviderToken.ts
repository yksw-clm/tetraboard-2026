import type {
  DeletionRevocation,
  DeletionRevocationClaim,
  DeletionRevocationResult,
} from "@tetraboard/context-privacy";
import type { AuthEnv } from "../../adapters/account/auth";
import { unsealToken } from "../account/authTokens";
import { twitterClientCredentials } from "../account/twitterOAuth";
import { minimumRevocationClaimToSendMs, revocationRequestTimeoutMs } from "./revocationTiming";

export async function revokeProviderToken(
  env: AuthEnv,
  revocation: DeletionRevocation,
  claim: DeletionRevocationClaim,
  permitSend: () => Promise<boolean>,
): Promise<DeletionRevocationResult> {
  const { provider, requireSuccess } = revocation;
  if (!revocation.token) return requireSuccess ? "rejected" : "success";
  const token = await unsealToken(env, revocation.token);
  const headers = new Headers({ "Content-Type": "application/x-www-form-urlencoded" });
  let endpoint: string;
  if (provider === "google") endpoint = "https://oauth2.googleapis.com/revoke";
  else if (provider === "discord") {
    endpoint = "https://discord.com/api/oauth2/token/revoke";
    headers.set(
      "Authorization",
      `Basic ${btoa(`${env.DISCORD_CLIENT_ID ?? ""}:${env.DISCORD_CLIENT_SECRET ?? ""}`)}`,
    );
  } else if (provider === "twitter") {
    const credentials = twitterClientCredentials(env);
    if (!credentials) return "rejected";
    endpoint = "https://api.x.com/2/oauth2/revoke";
    headers.set(
      "Authorization",
      `Basic ${btoa(`${credentials.clientId}:${credentials.clientSecret}`)}`,
    );
  } else return "rejected";

  const body = new URLSearchParams({ token });
  if (claim.expiresAtMs - Date.now() < minimumRevocationClaimToSendMs) return "rejected";
  if (!(await permitSend())) return "rejected";
  // 送信記録の書き込みから復帰した直後にも確認し、期限を越えた実行者は送信しません。
  if (claim.expiresAtMs - Date.now() < minimumRevocationClaimToSendMs) return "rejected";
  const signal = AbortSignal.timeout(revocationRequestTimeoutMs);
  const response = await fetch(endpoint, {
    method: "POST",
    headers,
    body,
    redirect: "manual",
    signal,
  }).catch(() => null);
  if (!response) return "uncertain";
  if (requireSuccess ? response.status === 200 : response.ok) return "success";
  if (response.status === 400) {
    const data = (await response.json().catch(() => null)) as { error?: string } | null;
    if (data?.error === "invalid_token") return requireSuccess ? "rejected" : "success";
    if (data?.error === "invalid_client") return "rejected";
  }
  // 認証拒否やレート制限は再試行可能です。中継先の5xxなどでは外部処理の状態を確定できません。
  if ([401, 403, 429].includes(response.status)) return "rejected";
  return "uncertain";
}
