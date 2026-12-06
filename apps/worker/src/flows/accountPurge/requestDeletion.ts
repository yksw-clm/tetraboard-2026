import {
  captureProviderHolds,
  readDeletionSubjects,
} from "../../adapters/privacy/deletionProviderHolds";
import type { AuthEnv } from "../../adapters/account/auth";
import {
  captureProviderRevocations,
  consumeSeatedChallenge,
  type CheckedDeletion,
  insertDeletionStatement,
  queueDeletionStatements,
  retireLinkedCredentials,
  saveDeletionReceiptStatement,
} from "../../adapters/privacy/deletionRequest";
import { captureSupporterDeletion } from "../../adapters/payments/supporterHandoff";
import { digest } from "../../crypto";
import { deletionCascadeStatements } from "./deletionCascade";
import { feedbackAccountHash } from "./feedbackAccountHash";

export async function requestDeletion(
  env: AuthEnv,
  id: string,
  receipt: string,
  checked?: CheckedDeletion,
) {
  const db = env.APP_DB;
  const tokenHash = await digest(receipt);
  const reporterHash = await feedbackAccountHash(env, id);
  // 同じ受付票の再送でも、新しく INSERT できた batch だけが連鎖を実行します。
  const deletion = { accountId: id, batchReceipt: `batch:${crypto.randomUUID()}` };
  const credentials = checked?.credentials ?? (await readDeletionSubjects(db, id)).results;
  const holds = await captureProviderHolds(env, deletion, credentials);
  const now = Date.now();
  const results = await db.batch([
    insertDeletionStatement(db, deletion, now, env.OAUTH_WRITE_DB_ID, checked),
    captureProviderRevocations(db, deletion, checked?.strict ?? false),
    ...holds,
    ...(checked ? [consumeSeatedChallenge(db, checked.proof, now)] : []),
    ...(await deletionCascadeStatements(env, deletion, reporterHash)),
    ...captureSupporterDeletion(db, deletion, now),
    ...(checked?.strict ? retireLinkedCredentials(db, deletion) : []),
    ...queueDeletionStatements(db, deletion),
    ...[
      "tournament_wait_reservations",
      "matchmaking_wait_reservations",
      "elo_rating_changes",
      "skill_rating_changes",
      "elo_rating_pending",
      "skill_rating_pending",
    ].map((table) =>
      db
        .prepare(
          `DELETE FROM ${table} WHERE account_id=? AND EXISTS(SELECT 1 FROM deleted_accounts WHERE id=? AND receipt_hash=?)`,
        )
        .bind(id, id, deletion.batchReceipt),
    ),
    db
      .prepare(
        "UPDATE tournament_entries SET deleted=1 WHERE account_id=? AND EXISTS(SELECT 1 FROM deleted_accounts WHERE id=? AND receipt_hash=?)",
      )
      .bind(id, id, deletion.batchReceipt),
    saveDeletionReceiptStatement(db, deletion, tokenHash),
  ]);
  return results[0].results.length === 1;
}
