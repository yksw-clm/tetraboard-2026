import type { AuthEnv } from "../account/auth";
import { authSecret } from "../account/authTokens";

export async function supporterViewerRef(env: AuthEnv, accountId: string, sessionId: string) {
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
    encoder.encode(`supporter-viewer:v1:${accountId}:${sessionId}`),
  );
  return btoa(String.fromCharCode(...new Uint8Array(hash)))
    .slice(0, 22)
    .replaceAll("+", "-")
    .replaceAll("/", "_");
}
