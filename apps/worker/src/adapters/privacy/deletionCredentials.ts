import type { LoginProvider } from "@tetraboard/context-account";
import type { AuthEnv } from "../account/auth";
import { unsealToken } from "../account/authTokens";
import { sessionExpiryMsSql } from "../account/sessionExpiry";
import { D1DeletionProviderAuthorization } from "./deletionProviderAuthorization";
import type { DeletionVerification } from "./deletionVerification";
import { minimumRevocationLifetimeMs, revocationRequestTimeoutMs } from "./revocationTiming";

export type DeletionCredential = {
  id: string;
  provider: LoginProvider;
  subject: string;
  added: number;
  token: string | null;
  expires: number | string | null;
  expiresMs: number | null;
};

export async function checkDeletionCredentials(env: AuthEnv, proof: DeletionVerification) {
  const { results: credentials } = await env.APP_DB.prepare(`SELECT id,providerId AS provider,
    accountId AS subject,addedLoginProvider AS added,accessToken AS token,
    accessTokenExpiresAt AS expires,${sessionExpiryMsSql("accessTokenExpiresAt")} AS expiresMs
    FROM account WHERE userId=? AND providerId IN ('google','discord')`)
    .bind(proof.accountId)
    .all<DeletionCredential>();
  const added = credentials.find((item) => item.added === 1);
  if (!added) return { credentials, strict: false, invalidOriginal: false, additional: null };

  const original = credentials.find((item) => item.added === 0);
  const pending = await new D1DeletionProviderAuthorization(env.APP_DB).hasPending(
    proof,
    added,
    Date.now(),
  );
  const [originalValid, addedValid] = await Promise.all([
    original ? providerTokenIsValid(env, original) : false,
    pending ? false : providerTokenIsValid(env, added),
  ]);
  const checkedAt = Date.now();
  return {
    credentials,
    strict: true,
    invalidOriginal: !originalValid || !hasRevocationLifetime(original?.expiresMs, checkedAt),
    additional: addedValid && hasRevocationLifetime(added.expiresMs, checkedAt) ? null : added,
  };
}

async function providerTokenIsValid(env: AuthEnv, credential: DeletionCredential) {
  if (!credential.token || !hasRevocationLifetime(credential.expiresMs)) return false;
  const url =
    credential.provider === "google"
      ? "https://openidconnect.googleapis.com/v1/userinfo"
      : "https://discord.com/api/users/@me";
  const token = await unsealToken(env, credential.token);
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    redirect: "manual",
    signal: AbortSignal.timeout(revocationRequestTimeoutMs),
  });
  if (response.status === 401 || response.status === 403) return false;
  if (response.status === 400) {
    const body = (await response.json().catch(() => null)) as { error?: unknown } | null;
    if (body?.error === "invalid_token") return false;
  }
  if (!response.ok) throw new Error("Provider credential could not be checked");
  const profile = (await response.json()) as { sub?: unknown; id?: unknown } | null;
  const subject = credential.provider === "google" ? profile?.sub : profile?.id;
  if (typeof subject !== "string") throw new Error("Provider credential subject missing");
  return subject === credential.subject;
}

function hasRevocationLifetime(expiresAt: number | null | undefined, now = Date.now()) {
  return expiresAt != null && expiresAt >= now + minimumRevocationLifetimeMs;
}
