import type { LoginProvider } from "@tetraboard/context-account";
import { oauthCredentialProvidersSql } from "../../db/oauthCredentialProviders";
import type { AuthEnv } from "../account/auth";
import { unsealToken } from "../account/authTokens";
import { sessionExpiryMsSql } from "../account/sessionExpiry";
import { D1DeletionProviderAuthorization } from "./deletionProviderAuthorization";
import type { DeletionVerification } from "./deletionVerification";
import { providerAccessSubject } from "../account/providerAccessIdentity";
import { minimumRevocationLifetimeMs } from "./revocationTiming";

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
    FROM account WHERE userId=? AND providerId IN (${oauthCredentialProvidersSql})`)
    .bind(proof.accountId)
    .all<DeletionCredential>();
  const added = credentials.filter((item) => item.added === 1);
  if (!added.length)
    return { credentials, strict: false, invalidOriginal: false, additional: null };

  const original = credentials.find((item) => item.added === 0);
  const authorization = new D1DeletionProviderAuthorization(env.APP_DB);
  const pending = await Promise.all(
    added.map((credential) => authorization.hasPending(proof, credential, Date.now())),
  );
  const [originalValid, ...addedValid] = await Promise.all([
    original ? providerTokenIsValid(env, original) : false,
    ...added.map((credential, index) => !pending[index] && providerTokenIsValid(env, credential)),
  ]);
  const checkedAt = Date.now();
  return {
    credentials,
    strict: true,
    invalidOriginal: !originalValid || !hasRevocationLifetime(original?.expiresMs, checkedAt),
    additional:
      added.find(
        (credential, index) =>
          !addedValid[index] || !hasRevocationLifetime(credential.expiresMs, checkedAt),
      ) ?? null,
  };
}

async function providerTokenIsValid(env: AuthEnv, credential: DeletionCredential) {
  if (!credential.token || !hasRevocationLifetime(credential.expiresMs)) return false;
  const token = await unsealToken(env, credential.token);
  return (await providerAccessSubject(credential.provider, token)) === credential.subject;
}

function hasRevocationLifetime(expiresAt: number | null | undefined, now = Date.now()) {
  return expiresAt != null && expiresAt >= now + minimumRevocationLifetimeMs;
}
