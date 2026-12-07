import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import {
  deletionDeploymentCounts,
  hasDeployedDeletionOrder,
  readD1Result,
} from "../deletionDeployment";

function database(through: string) {
  const db = new Database(":memory:");
  const directory = new URL("../../../apps/worker/migrations/", import.meta.url);
  for (const file of readdirSync(directory)
    .filter((name) => name.slice(0, 4) <= through)
    .sort())
    db.exec(readFileSync(new URL(file, directory), "utf8"));
  return db;
}

function counts(db: Database, deployed = false) {
  return deletionDeploymentCounts(
    async (sql) => db.query<Record<string, unknown>, []>(sql).get()!,
    deployed,
  );
}

test.each(["0058", "0068"])(
  "%s: 旧台帳の再照会は、解消後も旧認可の寿命が過ぎるまで停止する",
  async (through) => {
    using db = database(through);
    expect(await counts(db)).toEqual({ unidentified: 0, recent: 0 });
    db.exec(`INSERT INTO deleted_accounts(id,requested_at_ms,receipt_hash,provider,revocation_token)
    VALUES ('old',1,'old-receipt','google','sealed')`);
    expect(await counts(db)).toEqual({ unidentified: 1, recent: 0 });
    db.exec("UPDATE deleted_accounts SET revocation_token=NULL WHERE id='old'");
    expect(await counts(db)).toEqual({ unidentified: 0, recent: 1 });
    db.exec(`UPDATE deleted_accounts SET revocation_token=NULL,completed_at_ms=unixepoch('now')*1000
    WHERE id='old'`);
    expect(await counts(db)).toEqual({ unidentified: 0, recent: 1 });
    db.exec(`INSERT INTO deleted_accounts(id,requested_at_ms,receipt_hash,provider,revocation_token)
    VALUES ('new-pending',1,'other-receipt','discord','sealed')`);
    expect(await counts(db)).toEqual({ unidentified: 1, recent: 1 });
    db.exec(`DELETE FROM deleted_accounts WHERE id='new-pending';
    UPDATE deleted_accounts SET completed_at_ms=(unixepoch('now')-601)*1000 WHERE id='old'`);
    expect(await counts(db)).toEqual({ unidentified: 0, recent: 0 });
  },
);

test("新台帳は元accountの同じプロバイダー又はHMACがある行だけを識別できる", async () => {
  using db = database("0068");
  db.exec(`INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES ('a','','a@example.test',0,1,1);
    INSERT INTO account(id,accountId,providerId,userId,createdAt,updatedAt)
    VALUES ('original','original-subject','discord','a',1,1);
    INSERT INTO deleted_accounts(id,requested_at_ms,receipt_hash) VALUES ('a',1,'r'),('b',1,'s');
    INSERT INTO deletion_revocations(account_id,provider,token) VALUES ('a','discord','sealed'),('b','google','sealed');
    INSERT INTO deletion_provider_holds VALUES ('b','google','hash')`);
  expect(await counts(db)).toEqual({ unidentified: 0, recent: 0 });
  db.exec(
    "DELETE FROM deletion_provider_holds; UPDATE deletion_revocations SET provider='google' WHERE account_id='a'",
  );
  expect(await counts(db, true)).toEqual({ unidentified: 2, recent: 0 });
});

test("migration済みでも旧Worker稼働中は直近完了を停止条件にし、配信後の正規退会は止めない", async () => {
  using db = database("0068");
  db.exec(`INSERT INTO deleted_accounts(id,requested_at_ms,receipt_hash,completed_at_ms)
    VALUES ('complete',1,'receipt',unixepoch('now')*1000)`);
  expect(await counts(db)).toEqual({ unidentified: 0, recent: 1 });
  expect(await counts(db, true)).toEqual({ unidentified: 0, recent: 0 });
});

test("失敗応答、エラー本文、想定外の件数や配置を判定に使わない", async () => {
  expect(readD1Result('[{"success":true,"results":[{"unidentified":0}]}]')).toEqual({
    unidentified: 0,
  });
  for (const output of [
    "",
    "{}",
    '[{"success":false,"results":[{}]}]',
    '[{"success":true,"results":[]}]',
  ])
    expect(() => readD1Result(output)).toThrow();
  await expect(deletionDeploymentCounts(async () => ({ account: "1" }))).rejects.toThrow();
  await expect(
    deletionDeploymentCounts(async () => {
      throw new Error("offline");
    }),
  ).rejects.toThrow();
  using db = database("0058");
  await expect(counts(db, true)).rejects.toThrow();
});

test("配信されている全バージョンが所定のタグを持つ場合だけ待機を省略できる", async () => {
  const oldId = "00000000-0000-0000-0000-000000000000";
  const newId = "10000000-0000-0000-0000-000000000000";
  const tag = "tb264-oauth-revocation-order-v1";
  const status =
    (oldPercentage: number, newPercentage: number) =>
    async (...command: string[]) => {
      if (command[0] === "deployments")
        return JSON.stringify({
          versions: [
            ...(oldPercentage ? [{ version_id: oldId, percentage: oldPercentage }] : []),
            ...(newPercentage ? [{ version_id: newId, percentage: newPercentage }] : []),
          ],
        });
      return JSON.stringify({
        id: command[2],
        annotations: command[2] === newId ? { "workers/tag": tag } : {},
      });
    };
  expect(await hasDeployedDeletionOrder(status(100, 0), tag)).toBe(false);
  expect(await hasDeployedDeletionOrder(status(25, 75), tag)).toBe(false);
  expect(await hasDeployedDeletionOrder(status(0, 100), tag)).toBe(true);
  await expect(hasDeployedDeletionOrder(status(0, 60), tag)).rejects.toThrow();
  await expect(hasDeployedDeletionOrder(async () => "[]", tag)).rejects.toThrow();
});

test("配信シェルは migration の後に再照会し、途中で見つかった不明ジョブを越えて配信しない", () => {
  const config = Bun.YAML.parse(
    readFileSync(new URL("../../../.github/workflows/ci.yml", import.meta.url), "utf8"),
  ) as {
    jobs: { deploy: { steps: { name?: string; run?: string }[] } };
  };
  const steps = config.jobs.deploy.steps;
  const beforeAI = steps.findIndex(
    (step) => step.name === "Check pending OAuth revocations before deployment",
  );
  const ai = steps.findIndex(
    (step) => step.name === "Deploy and verify production AI before the application",
  );
  expect(beforeAI).toBeGreaterThan(-1);
  expect(beforeAI).toBeLessThan(ai);
  const code = steps.find((step) => step.name === "Apply migrations and deploy environment")?.run;
  expect(code).toBeDefined();
  const execute = (target: string, failBeforeDeploy: boolean) =>
    Bun.spawnSync([
      "bash",
      "-ec",
      `
    export CLOUDFLARE_API_TOKEN=local CLOUDFLARE_ACCOUNT_ID=local
    export DEPLOY_ENV="$1" DELETION_ORDER_WORKER_TAG=review-tag
    export GITHUB_SHA=sha GITHUB_REF_NAME=branch GITHUB_REPOSITORY=repo GITHUB_OUTPUT=/dev/null
    gh() { echo sha; }
    migrations=0
    bun() {
      if [[ "$1" = scripts/ci/deletionDeployment.ts ]]; then
        echo "verify $2"
        if [[ "$migrations" = 1 && "$fail_after_migration" = true ]]; then return 1; fi
      elif [[ "$4" = db:migrate:* ]]; then
        echo "$4"; migrations=1
      else
        echo "$4 $5 $6"
      fi
    }
    fail_after_migration="$2"
    ${code}
  `,
      "bash",
      target,
      String(failBeforeDeploy),
    ]);
  const stopped = execute("development", true);
  expect(stopped.exitCode).toBe(1);
  expect(stopped.stdout.toString().trim().split("\n")).toEqual([
    "verify development",
    "db:migrate:development",
    "verify development",
  ]);
  const succeeded = execute("production", false);
  expect(succeeded.exitCode).toBe(0);
  expect(succeeded.stdout.toString().trim().split("\n")).toEqual([
    "verify production",
    "db:migrate:production",
    "verify production",
    "deploy --tag review-tag",
  ]);
});
