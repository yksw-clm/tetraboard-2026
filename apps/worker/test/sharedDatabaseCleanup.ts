import { env } from "cloudflare:workers";

export async function cleanupSharedDatabase(): Promise<void> {
  // 退会済みの判定は残し、次のテストの退会処理が未完了ジョブを拾うのを防ぎます。
  await env.APP_DB.batch([
    env.APP_DB.prepare("DELETE FROM deletion_revocation_attempts"),
    env.APP_DB.prepare("DELETE FROM deletion_compatibility_attempts"),
    env.APP_DB.prepare("DELETE FROM deletion_revocations"),
    env.APP_DB.prepare("DELETE FROM deletion_provider_holds"),
    env.APP_DB.prepare(
      "UPDATE deleted_accounts SET revocation_token=NULL WHERE revocation_token IS NOT NULL",
    ),
    env.APP_DB.prepare(
      "UPDATE deleted_accounts SET completed_at_ms=? WHERE completed_at_ms IS NULL",
    ).bind(Date.now()),
    env.APP_DB.prepare("DELETE FROM deletion_rooms"),
    env.APP_DB.prepare("DELETE FROM room_index"),
  ]);
}
