import type { LoginProvider } from "@tetraboard/context-account";
import { generateCodeChallenge, validateAuthorizationCode, type OAuth2Tokens } from "better-auth";
import { discord, google, twitter, verifyGoogleIdToken } from "better-auth/social-providers";
import { digest } from "../../crypto";
import { socialProviders, type AuthEnv } from "./auth";
import { sealToken } from "./authTokens";

export const loginProviderCallback = "/api/account/login-providers/callback";
export { providerAuthorizationLifetimeMs as loginProviderLinkLifetimeMs } from "./providerAuthorizationClock";

type OAuthStage = { state: string; codeVerifier: string; nonce: string | null };
export type OAuthStageWrite = {
  stateHash: string;
  codeVerifier: string;
  nonce: string | null;
};

export function oauthLinkSecret() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

function redirectURI(env: AuthEnv, provider: LoginProvider) {
  return new URL(`${loginProviderCallback}/${provider}`, env.APP_ORIGIN).href;
}

export async function createOAuthStage(
  env: AuthEnv,
  provider: LoginProvider,
  purpose?: "deletion",
) {
  const stage: OAuthStage = {
    state: purpose ? `${purpose}.${oauthLinkSecret()}` : oauthLinkSecret(),
    codeVerifier: oauthLinkSecret(),
    nonce: provider === "google" ? oauthLinkSecret() : null,
  };
  const options = socialProviders(env);
  const common = { ...stage, redirectURI: redirectURI(env, provider) };
  let url: URL;
  if (provider === "google") {
    url = await google({ ...options.google, prompt: "select_account" }).createAuthorizationURL(
      common,
    );
  } else if (provider === "discord") {
    url = await discord({ ...options.discord, prompt: "consent" }).createAuthorizationURL(common);
  } else {
    if (!options.twitter) throw new Error("X OAuth is not configured");
    url = await twitter(options.twitter).createAuthorizationURL(common);
  }
  if (stage.nonce) url.searchParams.set("nonce", stage.nonce);
  if (provider === "discord") {
    // 固定版の Discord アダプターは PKCE を転送しないため、認可 URL に S256 を追加します。
    url.searchParams.set("code_challenge", await generateCodeChallenge(stage.codeVerifier));
    url.searchParams.set("code_challenge_method", "S256");
  }
  const write: OAuthStageWrite = {
    stateHash: await digest(stage.state),
    codeVerifier: stage.codeVerifier,
    nonce: stage.nonce,
  };
  return { url, write };
}

export interface VerifiedLoginCredential {
  provider: LoginProvider;
  subject: string;
  verifiedEmail: boolean;
  tokens: OAuth2Tokens;
}

export async function verifyLoginCredential(
  env: AuthEnv,
  provider: LoginProvider,
  code: string,
  codeVerifier: string,
  nonce: string | null,
): Promise<VerifiedLoginCredential | null> {
  const options = socialProviders(env);
  const common = { code, codeVerifier, redirectURI: redirectURI(env, provider) };
  if (provider === "google") {
    const tokens = await google(options.google).validateAuthorizationCode(common);
    if (!tokens?.idToken || !nonce) return null;
    const claims = await verifyGoogleIdToken({
      token: tokens.idToken,
      audience: options.google.clientId,
      nonce,
    });
    if (typeof claims?.sub !== "string" || !claims.sub || typeof claims.exp !== "number")
      return null;
    return {
      provider,
      subject: claims.sub,
      verifiedEmail: claims.email_verified === true && hasEmail(claims.email),
      tokens,
    };
  }
  if (provider === "twitter") {
    if (!options.twitter) return null;
    const adapter = twitter(options.twitter);
    const tokens = await adapter.validateAuthorizationCode(common);
    const info = await adapter.getUserInfo(tokens);
    return info ? { provider, subject: info.data.data.id, verifiedEmail: false, tokens } : null;
  }
  // 認可 URL と同じ検証子を渡すため、固定版の共通のコード交換を使います。
  const tokens = await validateAuthorizationCode({
    ...common,
    options: options.discord,
    tokenEndpoint: "https://discord.com/api/oauth2/token",
  });
  if (!tokens?.accessToken) return null;
  const info = await discord(options.discord).getUserInfo(tokens);
  const subject = info?.data.id;
  if (typeof subject !== "string" || !subject) return null;
  return {
    provider,
    subject,
    verifiedEmail: info?.user.emailVerified === true && hasEmail(info.user.email),
    tokens,
  };
}

function hasEmail(value: unknown) {
  return typeof value === "string" && value.trim().length > 0;
}

export async function sealLoginCredential(env: AuthEnv, credential: VerifiedLoginCredential) {
  const { tokens } = credential;
  if (!tokens.accessToken) throw new Error("OAuth access token missing");
  return {
    provider: credential.provider,
    subject: credential.subject,
    accessToken: await sealToken(env, tokens.accessToken),
    accessTokenExpiresAt: tokens.accessTokenExpiresAt?.toISOString() ?? null,
    scope: tokens.scopes?.join(",") ?? null,
  };
}

export function callbackAuthorizationCode(params: URLSearchParams, provider: LoginProvider) {
  const code = params.get("code");
  const issuer = params.get("iss");
  const expectedIssuer = {
    google: "https://accounts.google.com",
    discord: "https://discord.com",
    twitter: null,
  }[provider];
  if (
    !code ||
    params.getAll("code").length !== 1 ||
    params.getAll("iss").length > 1 ||
    (issuer !== null && issuer !== expectedIssuer)
  )
    return null;
  return code;
}
