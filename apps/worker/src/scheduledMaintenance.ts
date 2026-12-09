import { maintainProfileHeaders } from "./adapters/payments/profileHeaderCleanup";
import { maintainSupporterWithdrawals } from "./adapters/payments/supporterWithdrawal";
import { maintainSupporterOperations } from "./adapters/payments/supporterRecovery";
import {
  oauthDatabaseNow,
  providerAuthorizationLifetimeMs,
} from "./adapters/account/providerAuthorizationClock";
import { cleanupLobbyChat } from "./adapters/community/chatCleanup";
import { cleanupBoardReports } from "./adapters/community/boardCleanup";
import { processDeletions } from "./flows/accountPurge/processDeletions";
import { recoverAccountReservations } from "./flows/accountSeats/reserve";
import { retryPendingMatchClaims } from "./flows/matchSave/claims";
import { deleteExpiredReports } from "./adapters/community/reports";
import { cleanupFeedback } from "./adapters/community/feedbackCleanup";
import { deleteUnusedAvatars } from "./routes/accountAvatars";
import { recoverTournaments } from "./adapters/tournament/recovery";
import { matchmakingQueueKeys } from "@tetraboard/protocol";
import { savePreviousMonthKpi } from "./kpi/monthly";
import { runRoomIndexRetention } from "./adapters/room/roomIndexRetention";
import { paymentConfig } from "./adapters/payments/config";
import { maintainConfiguredPayments } from "./adapters/payments/reconciliation";

const roomIndexRetentionEnabled = true;
const roomIndexRetentionInspectionEnabled = true;

export type MaintenanceTask = { name: string; run: () => Promise<unknown> };

/** 実行順を保ち、ひとつの失敗で他の期限処理や復旧を止めません。 */
export async function runMaintenanceTasks(tasks: readonly MaintenanceTask[]): Promise<void> {
  const failures: string[] = [];
  for (const task of tasks) {
    const startedAt = Date.now();
    let status: "success" | "failed" = "success";
    try {
      await task.run();
    } catch {
      status = "failed";
      failures.push(task.name);
    }
    // 例外の内容には認証値や個人情報が含まれ得るため、固定のジョブ名だけを記録します。
    console.info("Scheduled maintenance", {
      job: task.name,
      status,
      durationMs: Date.now() - startedAt,
    });
  }
  if (failures.length) throw new Error(`Scheduled maintenance failed: ${failures.join(", ")}`);
}

export async function runScheduledMaintenance(env: Env, scheduledAt?: number): Promise<void> {
  const payments = paymentConfig(env);
  await runMaintenanceTasks([
    { name: "account-deletions", run: () => processDeletions(env) },
    { name: "lobby-chat", run: () => cleanupLobbyChat(env.APP_DB) },
    { name: "board-reports", run: () => cleanupBoardReports(env.APP_DB) },
    { name: "kpi-monthly", run: () => savePreviousMonthKpi(env) },
    { name: "feedback", run: () => cleanupFeedback(env) },
    { name: "reports", run: () => deleteExpiredReports(env.APP_DB) },
    { name: "account-reservations", run: () => recoverAccountReservations(env) },
    {
      name: "matchmaking",
      run: async () => {
        for (const key of matchmakingQueueKeys)
          await env.MATCHMAKING_COORDINATOR.getByName(key).cleanupReleasedGroups();
      },
    },
    { name: "tournaments", run: () => recoverTournaments(env) },
    { name: "match-claims", run: () => retryPendingMatchClaims(env.APP_DB) },
    { name: "avatars", run: () => deleteUnusedAvatars(env) },
    { name: "profile-headers", run: () => maintainProfileHeaders(env) },
    { name: "expired-credentials", run: () => deleteExpiredCredentials(env) },
    {
      name: "room-index-retention",
      run: async () => {
        const stats = await runRoomIndexRetention(env, {
          deleteExpired: roomIndexRetentionEnabled,
          inspectCandidates: roomIndexRetentionInspectionEnabled,
        });
        console.info("Room index retention", stats);
        if (stats.failures) throw new Error("Room index retention failed");
      },
    },
    ...(payments || env.PAYMENT_ACCOUNT_SETUP_ID
      ? [
          {
            name: "payment-reconcile",
            run: async () => {
              const results = await Promise.allSettled([
                maintainConfiguredPayments(env, payments, scheduledAt),
                payments ? maintainSupporterOperations(env) : Promise.resolve(),
                payments ? maintainSupporterWithdrawals(env) : Promise.resolve(),
              ]);
              if (results.some(({ status }) => status === "rejected"))
                throw new Error("Payment maintenance failed");
            },
          },
        ]
      : []),
  ]);
}

async function deleteExpiredCredentials(env: Env): Promise<void> {
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  await env.APP_DB.batch([
    env.APP_DB.prepare("DELETE FROM login_provider_links WHERE expires_at_ms<=?").bind(now),
    env.APP_DB.prepare(`DELETE FROM deletion_provider_releases
      WHERE released_at_ms<=${oauthDatabaseNow}-${providerAuthorizationLifetimeMs}`),
    env.APP_DB.prepare("DELETE FROM guest_sessions WHERE expires_at_ms<=?").bind(now),
    env.APP_DB.prepare("DELETE FROM guest_oauth_flows WHERE expires_at_ms<=?").bind(now),
    env.APP_DB.prepare("DELETE FROM session WHERE expiresAt < ?").bind(nowIso),
    env.APP_DB.prepare("DELETE FROM verification WHERE expiresAt < ?").bind(nowIso),
    env.APP_DB.prepare("DELETE FROM deletion_provider_authorizations WHERE expires_at_ms<=?").bind(
      now,
    ),
    env.APP_DB.prepare("DELETE FROM deletion_flows WHERE expires_at_ms < ?").bind(now),
    env.APP_DB.prepare("DELETE FROM oauth_legal_consents WHERE expires_at_ms < ?").bind(now),
    env.APP_DB.prepare("DELETE FROM registration_oauth_states WHERE expires_at_ms <= ?").bind(now),
    env.APP_DB.prepare("DELETE FROM deletion_challenges WHERE expires_at_ms < ?").bind(now),
    env.APP_DB.prepare("DELETE FROM rateLimit WHERE lastRequest < ?").bind(now - 86400000),
  ]);
}
