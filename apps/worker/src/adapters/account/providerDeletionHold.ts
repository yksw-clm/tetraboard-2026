import type { AuthEnv } from "./auth";
import { authSecret } from "./authTokens";

export async function providerDeletionHash(env: AuthEnv, provider: string, subject: string) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(authSecret(env)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const input = encoder.encode(JSON.stringify(["pending-deletion", provider, subject]));
  const signed = await crypto.subtle.sign("HMAC", key, input);
  return Array.from(new Uint8Array(signed), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function providerNotHeldSql(provider: string, hash: string) {
  return `NOT EXISTS(SELECT 1 FROM deletion_provider_holds WHERE provider=${provider} AND subject_hash=${hash})`;
}
