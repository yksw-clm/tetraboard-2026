import { legalVersion } from "@tetraboard/protocol/privacy";
import { env } from "cloudflare:workers";
export const origin = "http://localhost:5173";
export async function accountFixture(
  completed = true,
  id = crypto.randomUUID() as string,
  db: D1Database = env.APP_DB,
) {
  const now = Date.now();
  const username = `u_${id.replace(/[^a-z0-9]/gi, "").slice(0, 16)}`;
  await db
    .prepare(
      "INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt, username, profileCompleted, publicProfileId) VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?)",
    )
    .bind(
      id,
      "登録名",
      `${id}@example.test`,
      new Date(now).toISOString(),
      new Date(now).toISOString(),
      completed ? username : null,
      completed ? 1 : 0,
      completed ? crypto.randomUUID() : null,
    )
    .run();
  if (
    completed &&
    (await db.prepare("SELECT 1 FROM sqlite_master WHERE name='legal_consents'").first())
  )
    await db.prepare("INSERT INTO legal_consents VALUES (?,?,?)").bind(id, legalVersion, now).run();
  const token = crypto.randomUUID();
  await db
    .prepare(
      "INSERT INTO session (id, userId, token, expiresAt, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(
      crypto.randomUUID(),
      id,
      token,
      new Date(now + 86400000).toISOString(),
      new Date(now).toISOString(),
      new Date(now).toISOString(),
    )
    .run();
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode("tetraboard-local-only-secret-at-least-32-characters"),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(token));
  const cookie = `tetraboard-2026.session_token=${encodeURIComponent(`${token}.${btoa(String.fromCharCode(...new Uint8Array(signature)))}`)}`;
  return {
    id,
    username,
    cookie,
    token,
    headers: { Cookie: cookie, Origin: origin, "Content-Type": "application/json" },
  };
}

export async function markGoogleSession(token: string, db = env.APP_DB) {
  await db.prepare("UPDATE session SET loginProvider='google' WHERE token=?").bind(token).run();
}

export async function adminAccountFixture() {
  const account = await accountFixture();
  await markGoogleSession(account.token);
  return account;
}
