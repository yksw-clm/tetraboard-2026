import { configuredDatabase, deploymentEnvironment } from "./oauthBoundaryConfig";
import { fileURLToPath } from "node:url";
import { providerAuthorizationLifetimeMs } from "../../apps/worker/src/adapters/account/providerAuthorizationClock";
import { oauthCredentialProvidersSql } from "../../apps/worker/src/db/oauthCredentialProviders";

type Row = Record<string, unknown>;
type Query = (sql: string) => Promise<Row>;

const requiredTables = ["account", "deleted_accounts"] as const;

export function readD1Result(output: string): Row {
  const data: unknown = JSON.parse(output);
  if (
    !Array.isArray(data) ||
    data.length !== 1 ||
    data[0]?.success !== true ||
    !Array.isArray(data[0].results) ||
    data[0].results.length !== 1
  )
    throw new Error("Unexpected D1 response");
  const row: unknown = data[0].results[0];
  if (!row || typeof row !== "object" || Array.isArray(row)) throw new Error("Unexpected D1 row");
  return row as Row;
}

function count(row: Row, key: string) {
  const value = row[key];
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    throw new Error("Invalid D1 count");
  return value;
}

export async function deletionDeploymentCounts(
  query: Query,
  deployed = false,
  databaseId?: string,
) {
  const tables = await query(`SELECT
    (SELECT COUNT(*) FROM sqlite_schema WHERE type='table' AND name='account') AS account,
    (SELECT COUNT(*) FROM sqlite_schema WHERE type='table' AND name='deleted_accounts') AS deleted_accounts,
    (SELECT COUNT(*) FROM sqlite_schema WHERE type='table' AND name='deletion_revocations') AS revocations,
    (SELECT COUNT(*) FROM sqlite_schema WHERE type='table' AND name='deletion_provider_holds') AS holds,
    (SELECT COUNT(*) FROM sqlite_schema WHERE type='table' AND name='deletion_provider_releases') AS releases,
    (SELECT COUNT(*) FROM sqlite_schema WHERE type='table' AND name='oauth_write_boundary') AS boundary`);
  if (requiredTables.some((table) => count(tables, table) !== 1))
    throw new Error("Missing baseline deletion tables");
  const revocations = count(tables, "revocations");
  const holds = count(tables, "holds");
  const releases = count(tables, "releases");
  if (revocations > 1 || holds > revocations || releases > holds || (deployed && releases !== 1))
    throw new Error("Unexpected deletion schema");

  if (count(tables, "boundary") === 1) {
    const row = await query("SELECT phase,database_id FROM oauth_write_boundary WHERE id=1");
    if (
      !(
        (row.phase === "preparing" && row.database_id === null) ||
        (row.phase === "open" && databaseId && row.database_id === databaseId)
      )
    )
      throw new Error("Database is not ready for deployment");
  }

  const missingSubject = `p.provider IS NULL OR p.provider NOT IN (${oauthCredentialProvidersSql}) OR (
    (SELECT COUNT(*) FROM account a WHERE a.userId=p.account_id
      AND a.providerId=p.provider AND a.accountId<>'')<>1
    ${holds ? "AND (SELECT COUNT(*) FROM deletion_provider_holds h WHERE h.account_id=p.account_id AND h.provider=p.provider)<>1" : ""}
  )`;
  // 旧 Worker では解除資格の消費と退会の完了が別の書き込みです。
  // 移行中だけ、その間の行も完了時刻を確かめられるまで待機対象にします。
  const legacySettling = `SELECT COUNT(*) FROM deleted_accounts d
    WHERE d.completed_at_ms>=CAST(unixepoch('now','subsec')*1000 AS INTEGER)-${providerAuthorizationLifetimeMs}
      OR (d.completed_at_ms IS NULL AND d.revocation_token IS NULL
        ${revocations ? "AND NOT EXISTS(SELECT 1 FROM deletion_revocations r WHERE r.account_id=d.id)" : ""})`;
  const counts = await query(`WITH pending AS (
    SELECT id AS account_id,provider FROM deleted_accounts
      WHERE completed_at_ms IS NULL AND revocation_token IS NOT NULL
    ${revocations ? "UNION ALL SELECT r.account_id,r.provider FROM deletion_revocations r JOIN deleted_accounts d ON d.id=r.account_id WHERE d.completed_at_ms IS NULL" : ""}
  )
  SELECT (SELECT COUNT(*) FROM pending p WHERE ${missingSubject}) AS unidentified,
    ${deployed ? "0" : `(${legacySettling})`} AS recent`);
  return { unidentified: count(counts, "unidentified"), recent: count(counts, "recent") };
}

export async function hasDeployedDeletionOrder(
  run: (...command: string[]) => Promise<string>,
  tag: string,
) {
  const deployment = JSON.parse(await run("deployments", "status")) as { versions?: unknown };
  if (!Array.isArray(deployment?.versions) || deployment.versions.length === 0)
    throw new Error("Invalid Worker deployment");
  let traffic = 0;
  const current = await Promise.all(
    deployment.versions.map(async (version) => {
      if (
        typeof version?.version_id !== "string" ||
        !/^[a-f0-9-]{36}$/i.test(version.version_id) ||
        typeof version.percentage !== "number" ||
        !Number.isFinite(version.percentage) ||
        version.percentage <= 0 ||
        version.percentage > 100
      )
        throw new Error("Invalid Worker version");
      traffic += version.percentage;
      const details = JSON.parse(await run("versions", "view", version.version_id));
      if (
        details?.id !== version.version_id ||
        (details.annotations != null &&
          (typeof details.annotations !== "object" || Array.isArray(details.annotations))) ||
        (details.annotations?.["workers/tag"] != null &&
          typeof details.annotations["workers/tag"] !== "string")
      )
        throw new Error("Unexpected Worker version details");
      return details.annotations?.["workers/tag"] === tag;
    }),
  );
  if (Math.abs(traffic - 100) > 0.000001) throw new Error("Invalid Worker traffic split");
  return current.every(Boolean);
}

if (import.meta.main) {
  try {
    const target = deploymentEnvironment(process.argv[2]);
    const databaseId = await configuredDatabase(target);
    const tag = process.env.DELETION_ORDER_WORKER_TAG;
    if (!tag) throw new Error("Invalid environment");
    const cwd = fileURLToPath(new URL("../../apps/worker/", import.meta.url));
    const run = async (...command: string[]) => {
      const process = Bun.spawn(["bun", "run", "wrangler", ...command, "--env", target, "--json"], {
        cwd,
        stdout: "pipe",
        stderr: "ignore",
        signal: AbortSignal.timeout(60_000),
      });
      const [output, exit] = await Promise.all([
        new Response(process.stdout).text(),
        process.exited,
      ]);
      if (exit !== 0) throw new Error("Cloudflare preflight command failed");
      return output;
    };
    const deployed = await hasDeployedDeletionOrder(run, tag);
    const counts = await deletionDeploymentCounts(
      async (sql) =>
        readD1Result(await run("d1", "execute", "APP_DB", "--remote", "--command", sql)),
      deployed,
      databaseId,
    );
    console.log(JSON.stringify(counts));
    if (counts.unidentified !== 0 || counts.recent !== 0) process.exitCode = 1;
  } catch {
    console.error("Deletion deployment preflight could not verify counts.");
    process.exitCode = 1;
  }
}
