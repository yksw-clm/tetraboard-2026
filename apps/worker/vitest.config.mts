import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { flattenDiagnosticMessageText, parseConfigFileTextToJson } from "typescript";
import { defineConfig } from "vitest/config";
import { BaseSequencer, type TestSpecification } from "vitest/node";
import { workerTestPattern } from "../../scripts/ci/workerGroups";

// JSONCの実行条件だけを読み、Wranglerの個人設定ローダーを通しません。
const configPath = fileURLToPath(new URL("./wrangler.jsonc", import.meta.url));
const { config, error } = parseConfigFileTextToJson(configPath, readFileSync(configPath, "utf8"));
if (error) throw new Error(flattenDiagnosticMessageText(error.messageText, "\n"));

class WorkerSequencer extends BaseSequencer {
  override async sort(files: TestSpecification[]) {
    return [...files].sort(
      (a, b) =>
        statSync(b.moduleId).size - statSync(a.moduleId).size ||
        a.moduleId.localeCompare(b.moduleId),
    );
  }
}

async function testMigrations() {
  const migrations = await readD1Migrations(
    fileURLToPath(new URL("./migrations", import.meta.url)),
  );
  // 大半のfixtureは公開後のDBを使います。閉じた初期値は実migrationのDB試験で検証します。
  return migrations.map((migration) =>
    migration.name === "0069_oauth_write_boundary.sql"
      ? {
          ...migration,
          queries: [
            ...migration.queries.map((query) =>
              query.replace(
                "(NEW.oauth_write_started_at_ms > opened_at_ms",
                "(opened_at_ms=0 OR NEW.oauth_write_started_at_ms > opened_at_ms",
              ),
            ),
            "UPDATE oauth_write_boundary SET phase='open', opened_at_ms=0,database_id='00000000-0000-4000-8000-000000000001' WHERE id=1",
          ],
        }
      : migration,
  );
}

export function workerTestConfig(extraBindings: Record<string, string> = {}) {
  return defineConfig({
    plugins: [
      cloudflareTest(async () => ({
        main: config.main,
        remoteBindings: false,
        miniflare: {
          compatibilityDate: config.compatibility_date,
          compatibilityFlags: config.compatibility_flags,
          durableObjects: {
            CPU_CAPACITY: { className: "CpuCapacity", useSQLite: true },
            GAME_ROOM: { className: "GameRoom", useSQLite: true },
            MATCHMAKING_COORDINATOR: { className: "MatchmakingCoordinator", useSQLite: true },
            TOURNAMENT_COORDINATOR: { className: "TournamentCoordinator", useSQLite: true },
          },
          r2Buckets: ["OBJECT_STORAGE"],
          modulesRules: [{ type: "CompiledWasm", include: ["**/webp_dec.wasm"] }],
          d1Databases: {
            APP_DB: "app-tests",
            PAYMENT_TEST_DB: "payment-tests",
            SUPPORTER_BADGE_LIVE_TEST_DB: "supporter-badge-live-tests",
            PAYMENT_WEBHOOK_BOUNDARY_TEST_DB: "payment-webhook-boundary-tests",
            ADMIN_USERS_TEST_DB: "admin-users-tests",
            OAUTH_CUTOVER_TEST_DB: "oauth-cutover-tests",
            OAUTH_SEAL_SOURCE_DB: "oauth-seal-source-tests",
            OAUTH_SEAL_TARGET_DB: "oauth-seal-target-tests",
            ANALYTICS_REGISTRATION_TEST_DB: "analytics-registration-tests",
            LOBBY_TEST_DB: "lobby-tests",
            MATCH_COMPATIBILITY_TEST_DB: "match-compatibility-tests",
            PUBLIC_MATCH_TEST_DB: "public-match-tests",
            MATCH_SHARE_TEST_DB: "match-share-tests",
            NOTIFICATION_TEST_DB: "notification-tests",
            HISTORICAL_NOTIFICATION_TEST_DB: "historical-notification-tests",
            NOTIFICATION_MIGRATION_TEST_DB: "notification-migration-tests",
            BOARD_NUMBER_MIGRATION_TEST_DB: "board-number-migration-tests",
            HISTORICAL_BADGE_TEST_DB: "historical-badge-tests",
            ANNOUNCEMENT_BASELINE_TEST_DB: "announcement-baseline-tests",
            ROOM_INDEX_TEST_DB: "room-index-tests",
            LOBBY_ROOM_CARDS_TEST_DB: "lobby-room-cards-tests",
            TOURNAMENT_MIGRATION_TEST_DB: "tournament-migration-tests",
            TOURNAMENT_PRIVACY_TEST_DB: "tournament-privacy-tests",
            SCHEDULED_MAINTENANCE_TEST_DB: "scheduled-maintenance-tests",
            PRIVACY_CONCURRENCY_TEST_DB: "privacy-concurrency-tests",
            GUEST_FENCES_TEST_DB: "guest-fences-tests",
            GUEST_MERGES_TEST_DB: "guest-merges-tests",
            COMMUNITY_BATCHES_TEST_DB: "community-batches-tests",
          },
          bindings: {
            APP_ORIGIN: "http://localhost:5173",
            OAUTH_WRITE_DB_ID: "00000000-0000-4000-8000-000000000001",
            MODERATOR_TOKEN: "test-moderator-token",
            FEEDBACK_HASH_SECRET: "feedback-test-only-secret-at-least-32-characters",
            BETTER_AUTH_SECRET: "tetraboard-local-only-secret-at-least-32-characters",
            GOOGLE_CLIENT_ID: "test-google",
            GOOGLE_CLIENT_SECRET: "test-google-secret",
            DISCORD_CLIENT_ID: "test-discord",
            DISCORD_CLIENT_SECRET: "test-discord-secret",
            TEST_PAYMENT_CONFIG: {
              STRIPE_SECRET_KEY: "sk_test_worker_fixture",
              STRIPE_WEBHOOK_SECRET: "whsec_worker_fixture",
              PAYMENT_CORRELATION_SECRET: "payment-correlation-worker-fixture",
              STRIPE_PRICE_ID: "price_worker_fixture",
              PAYMENT_ACCOUNT_SETUP_ID: "acct_fixture",
            },
            ...extraBindings,
            TEST_MIGRATIONS: await testMigrations(),
            OAUTH_CUTOVER_MIGRATIONS: await readD1Migrations(
              fileURLToPath(new URL("./migrations", import.meta.url)),
            ),
          },
        },
      })),
    ],
    test: {
      // 別プロセス間でresults.jsonを共有せず、過去の実行時間で順序を変えません。
      cache: false,
      sequence: { sequencer: WorkerSequencer },
      include: [workerTestPattern],
      setupFiles: ["./test/setup.ts"],
      // 別のI/OコンテキストからのログでVitestのRPCが停止する上流不具合を回避します。
      disableConsoleIntercept: true,
    },
  });
}
export default workerTestConfig();
