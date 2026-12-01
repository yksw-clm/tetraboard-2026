import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { databaseIdPattern } from "../../apps/worker/src/adapters/account/oauthWriteBoundary";
import { configuredDatabase, deploymentEnvironment } from "./oauthBoundaryConfig";
import {
  assertChanged,
  captureArchive,
  object,
  openPrepared,
  openRestored,
  operatorEvidence,
  readBoundary,
  sealArchive,
  sealSource,
  stageRestore,
  unsealArchive,
  type Query,
} from "./oauthBoundaryRecovery";
import { drainBoundarySql, sourceBlockersSql } from "./oauthBoundarySql";

function remoteDatabase(id: string): Query {
  const account = process.env.CLOUDFLARE_ACCOUNT_ID;
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!account || !/^[0-9a-f]{32}$/.test(account) || !token || !databaseIdPattern.test(id))
    throw new Error("Cloudflare environment is unverified");
  const url = `https://api.cloudflare.com/client/v4/accounts/${account}/d1/database/${id}/query`;
  return async (sql, ...params) => {
    const response = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        sql,
        params: params.map((value) => {
          if (value === null) throw new Error("Null D1 query parameter");
          return String(value);
        }),
      }),
      signal: AbortSignal.timeout(30_000),
      redirect: "error",
    });
    if (!response.ok) throw new Error("D1 query failed");
    const data = object(await response.json());
    if (
      data.success !== true ||
      !Array.isArray(data.result) ||
      data.result.length !== 1 ||
      data.result[0]?.success !== true ||
      !Array.isArray(data.result[0].results)
    )
      throw new Error("Unexpected D1 response");
    return data.result[0].results.map(object);
  };
}

async function readProtected(path: string) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const info = await file.stat();
    if (!info.isFile() || info.mode & 0o077 || info.size > 16_000_000)
      throw new Error("Protect the source file");
    return JSON.parse(await file.readFile("utf8")) as unknown;
  } finally {
    await file.close();
  }
}

async function writeProtected(path: string, contents: string) {
  const file = await open(path, "wx", 0o600);
  try {
    await file.writeFile(contents);
  } finally {
    await file.close();
  }
}

async function main() {
  // inspect <env> <output> [target-id]
  // drain|seal|open <env> <evidence>
  // capture|stage|reopen <env> <evidence> <target-id> <archive>
  const [command, env, evidencePath, targetId, archivePath, extra] = process.argv.slice(2);
  const environment = deploymentEnvironment(env);
  if (!evidencePath || extra) throw new Error("Invalid arguments");
  const sourceId = await configuredDatabase(environment);
  const otherId = await configuredDatabase(
    environment === "development" ? "production" : "development",
  );
  if (
    targetId &&
    (!databaseIdPattern.test(targetId) || targetId === sourceId || targetId === otherId)
  )
    throw new Error("Invalid detached database");
  const source = remoteDatabase(sourceId);
  const target = targetId ? remoteDatabase(targetId) : source;

  if (command === "inspect" && !archivePath) {
    const state = await readBoundary(target);
    const [blockers] = await target(sourceBlockersSql);
    await writeProtected(
      evidencePath,
      JSON.stringify({ ...state, environment, databaseId: targetId ?? sourceId, blockers }),
    );
    return;
  }

  const evidence = await readProtected(evidencePath);
  if (command === "open" && !targetId) return openPrepared(source, environment, sourceId, evidence);
  if (command === "seal" && !targetId) return sealSource(source, environment, sourceId, evidence);
  if (command === "drain" && !targetId) {
    const state = await readBoundary(source);
    operatorEvidence(evidence, environment, sourceId, state, "drain");
    if (state.phase === "draining" && state.databaseId === sourceId) return;
    assertChanged(
      await source(
        drainBoundarySql,
        crypto.randomUUID().replaceAll("-", ""),
        state.challenge,
        sourceId,
      ),
    );
    return;
  }
  if (!targetId || !archivePath) throw new Error("Missing restore arguments");
  const secret = process.env.BETTER_AUTH_SECRET ?? "";
  if (command === "capture") {
    const archive = await captureArchive(source, environment, sourceId, targetId, evidence);
    await writeProtected(archivePath, sealArchive(archive, secret));
    return;
  }
  const archive = unsealArchive(
    await readProtected(archivePath),
    secret,
    environment,
    sourceId,
    targetId,
  );
  if (command === "stage") return stageRestore(source, target, archive, evidence);
  if (command === "reopen") return openRestored(source, target, archive, evidence);
  throw new Error("Unknown action");
}

if (import.meta.main) {
  try {
    await main();
    console.log(JSON.stringify({ completed: 1 }));
  } catch {
    console.error("OAuth boundary operation could not be verified.");
    process.exitCode = 1;
  }
}
