import { symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";
import type { AuthEnv } from "./auth";
export function authSecret(env: AuthEnv) {
  const secret =
    env.BETTER_AUTH_SECRET ??
    (new URL(env.APP_ORIGIN).protocol === "http:"
      ? "tetraboard-local-only-secret-at-least-32-characters"
      : undefined);
  if (!secret) throw new Error("Authentication is not configured");
  return secret;
}
export async function unsealToken(env: AuthEnv, token: string) {
  return symmetricDecrypt({ key: authSecret(env), data: token });
}

export function sealToken(env: AuthEnv, token: string) {
  return symmetricEncrypt({ key: authSecret(env), data: token });
}

export async function accountSessionRef(
  env: AuthEnv,
  purpose: "supporter-viewer" | "room-entry-guest",
  accountId: string,
  sessionId: string,
) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(authSecret(env)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const hash = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(`${purpose}:v1:${accountId}:${sessionId}`),
  );
  return btoa(String.fromCharCode(...new Uint8Array(hash)))
    .slice(0, 22)
    .replaceAll("+", "-")
    .replaceAll("/", "_");
}
