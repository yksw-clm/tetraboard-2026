import type { OAuth2Tokens } from "better-auth";
import type { AuthEnv } from "./auth";
import { providerAccessSubject } from "./providerAccessIdentity";

export function twitterClientCredentials({ X_CLIENT_ID, X_CLIENT_SECRET }: AuthEnv) {
  if (X_CLIENT_ID && X_CLIENT_SECRET)
    return { clientId: X_CLIENT_ID, clientSecret: X_CLIENT_SECRET };
}

export function twitterOptions(env: AuthEnv) {
  const credentials = twitterClientCredentials(env);
  if (!credentials) return;
  return {
    ...credentials,
    disableDefaultScope: true,
    scope: ["tweet.read", "users.read"],
    getUserInfo: getTwitterUserInfo,
  };
}

async function getTwitterUserInfo({ accessToken }: OAuth2Tokens) {
  if (!accessToken) return null;
  // X の応答を取得できないときは Better Auth のコールバックで案内します。
  const id = await providerAccessSubject("twitter", accessToken).catch(() => null);
  if (!id) return null;
  return {
    user: { name: "", email: `${id}@twitter.placeholder.invalid`, emailVerified: false },
    data: { data: { id, name: "", username: "" } },
  };
}
