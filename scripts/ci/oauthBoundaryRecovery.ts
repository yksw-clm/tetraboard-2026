import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { databaseIdPattern } from "../../apps/worker/src/adapters/account/oauthWriteBoundary";
import { oauthCredentialProviders } from "../../apps/worker/src/db/oauthCredentialProviders";
import {
  backupQueries,
  backupReleasesSql,
  boundaryStatusSql,
  mergeReleasesSql,
  openBoundarySql,
  safeBackupSql,
  sealBoundarySql,
  stageBoundarySql,
  verifyReleasesSql,
} from "./oauthBoundarySql";

export type Row = Record<string, unknown>;
export type Query = (sql: string, ...params: (string | number | null)[]) => Promise<Row[]>;
type Phase = "preparing" | "draining" | "sealed" | "restoring" | "open";
export type Environment = "production" | "development";
type Release = [provider: (typeof oauthCredentialProviders)[number], hash: string, time: number];
type Archive = {
  format: 2;
  environment: Environment;
  source: string;
  target: string;
  sourceChallenge: string;
  challenge: string;
  capturedAt: number;
  protectedDigest: string;
  releases: Release[];
};
const challengePattern = /^[0-9a-f]{32}$/;
const hashPattern = /^[0-9a-f]{64}$/;

function integer(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function object(value: unknown): Row {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new Error("Invalid object");
  return value as Row;
}

export async function readBoundary(query: Query) {
  const [row, extra] = await query(boundaryStatusSql);
  if (
    !row ||
    extra ||
    !["preparing", "draining", "sealed", "restoring", "open"].includes(String(row.phase)) ||
    typeof row.challenge !== "string" ||
    !challengePattern.test(row.challenge) ||
    !integer(row.closed_at_ms) ||
    !integer(row.now_ms) ||
    row.closed_at_ms > row.now_ms ||
    (row.database_id !== null &&
      (typeof row.database_id !== "string" || !databaseIdPattern.test(row.database_id))) ||
    (row.phase === "sealed"
      ? !integer(row.sealed_at_ms) ||
        row.sealed_at_ms < row.closed_at_ms ||
        row.sealed_at_ms > row.now_ms
      : row.sealed_at_ms !== null) ||
    (row.phase !== "preparing" && row.database_id === null) ||
    (row.phase === "open"
      ? !integer(row.opened_at_ms) ||
        row.opened_at_ms < row.closed_at_ms ||
        row.opened_at_ms > row.now_ms ||
        row.database_id === null
      : row.opened_at_ms !== null)
  )
    throw new Error("Invalid D1 boundary");
  return {
    phase: row.phase as Phase,
    challenge: row.challenge,
    databaseId: row.database_id,
    closedAt: row.closed_at_ms,
    sealedAt: row.sealed_at_ms as number | null,
    now: row.now_ms,
  };
}

export function assertChanged(rows: Row[]) {
  if (rows.length !== 1 || rows[0]?.changed !== 1) throw new Error("Boundary did not change");
}

export function operatorEvidence(
  value: unknown,
  environment: Environment,
  id: string,
  state: Awaited<ReturnType<typeof readBoundary>>,
  purpose: "drain" | "seal" | "cutover" | "capture" | "restore",
) {
  const proof = object(value);
  if (
    proof.environment !== environment ||
    proof.databaseId !== id ||
    proof.challenge !== state.challenge ||
    !integer(proof.checkedAtMs) ||
    proof.checkedAtMs < state.closedAt ||
    proof.checkedAtMs > state.now ||
    proof.approved !== true ||
    typeof proof.record !== "string" ||
    !proof.record.trim() ||
    proof.record.length > 500
  )
    throw new Error("Missing operator evidence");
  if (
    purpose !== "drain" &&
    (proof.priorIntakeStopped !== true ||
      proof.priorRevocationStartsStopped !== true ||
      proof.externalRequestsAccountedFor !== true)
  )
    throw new Error("Previous revocations are unverified");
  if (purpose === "cutover" && proof.preparationFullyDeployed !== true)
    throw new Error("Preparation deployment is unverified");
  if (purpose !== "cutover" && proof.publicTrafficStopped !== true)
    throw new Error("Public traffic is unverified");
  if (
    purpose === "restore" &&
    (proof.targetDetached !== true ||
      proof.snapshotAndLedgersVerified !== true ||
      proof.sameServingHmacKey !== true)
  )
    throw new Error("Restore cannot be verified");
  if (purpose === "capture" && proof.sameServingHmacKey !== true)
    throw new Error("Backup key is unverified");
  return proof.checkedAtMs;
}

async function pages(read: (offset: number) => Promise<Row[]>, consume: (rows: Row[]) => void) {
  for (let offset = 0; ; offset += 50) {
    const rows = await read(offset);
    if (rows.length > 50) throw new Error("Invalid D1 page");
    consume(rows);
    if (rows.length < 50) return;
  }
}

async function protectedDigest(query: Query) {
  const digest = createHash("sha256");
  for (const [name, sql] of Object.entries(backupQueries)) {
    digest.update(name + "\n");
    await pages(
      (offset) => query(sql, offset),
      (rows) => {
        for (const row of rows)
          digest.update(
            JSON.stringify(Object.entries(row).sort(([a], [b]) => a.localeCompare(b))) + "\n",
          );
      },
    );
  }
  return digest.digest("hex");
}

function release(value: unknown, capturedAt: number): Release {
  if (
    !Array.isArray(value) ||
    value.length !== 3 ||
    !oauthCredentialProviders.includes(value[0]) ||
    typeof value[1] !== "string" ||
    !hashPattern.test(value[1]) ||
    !integer(value[2]) ||
    value[2] > capturedAt
  )
    throw new Error("Invalid release proof");
  return [value[0], value[1], value[2]];
}

async function capturedReleases(source: Query, capturedAt: number) {
  const releases: Release[] = [];
  let provider = "",
    hash = "";
  for (;;) {
    const rows = await source(backupReleasesSql, capturedAt, provider, hash);
    if (rows.length > 50) throw new Error("Invalid D1 page");
    for (const row of rows) {
      const item = release([row.provider, row.subject_hash, row.released_at_ms], capturedAt);
      if (item[0] < provider || (item[0] === provider && item[1] <= hash))
        throw new Error("Invalid release cursor");
      [provider, hash] = item;
      releases.push(item);
    }
    // 毎時の期限削除で既読の行が消えても、未読の主キーを飛ばしません。
    if (rows.length < 50) return releases;
  }
}

export async function sealSource(
  source: Query,
  environment: Environment,
  sourceId: string,
  evidence: unknown,
) {
  const state = await readBoundary(source);
  const checkedAt = operatorEvidence(evidence, environment, sourceId, state, "seal");
  if (state.phase === "sealed" && state.databaseId === sourceId) return;
  assertChanged(await source(sealBoundarySql, state.challenge, sourceId, checkedAt));
}

export async function captureArchive(
  source: Query,
  environment: Environment,
  sourceId: string,
  target: string,
  evidence: unknown,
): Promise<Archive> {
  if (sourceId === target || !databaseIdPattern.test(target))
    throw new Error("Restore target must be separate");
  const state = await readBoundary(source);
  operatorEvidence(evidence, environment, sourceId, state, "capture");
  const [checkpoint] = await source(safeBackupSql, state.challenge, sourceId);
  const capturedAt = checkpoint?.captured_at_ms;
  if (!integer(capturedAt) || state.phase !== "sealed" || capturedAt !== state.sealedAt)
    throw new Error("Source is not sealed");
  const digest = await protectedDigest(source);
  const releases = await capturedReleases(source, capturedAt);
  const [protectedState] = await source(safeBackupSql, state.challenge, sourceId);
  if (!protectedState || digest !== (await protectedDigest(source)))
    throw new Error("Source changed during backup");
  return {
    format: 2,
    environment,
    source: sourceId,
    target,
    sourceChallenge: state.challenge,
    challenge: crypto.randomUUID().replaceAll("-", ""),
    capturedAt,
    protectedDigest: digest,
    releases,
  };
}

function sign(payload: string, secret: string) {
  if (secret.length < 32) throw new Error("Backup key is unavailable");
  return createHmac("sha256", secret)
    .update("tb264:oauth-restore:2\n")
    .update(payload)
    .digest("hex");
}

export function sealArchive(archive: Archive, secret: string) {
  const payload = JSON.stringify(archive);
  return JSON.stringify({ payload, signature: sign(payload, secret) });
}

export function unsealArchive(
  input: unknown,
  secret: string,
  environment: Environment,
  source: string,
  target: string,
): Archive {
  const { payload, signature } = object(input);
  if (
    typeof payload !== "string" ||
    typeof signature !== "string" ||
    !hashPattern.test(signature) ||
    !timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(sign(payload, secret), "hex"))
  )
    throw new Error("Invalid archive signature");
  const data = object(JSON.parse(payload));
  if (
    data.format !== 2 ||
    data.environment !== environment ||
    data.source !== source ||
    data.target !== target ||
    source === target ||
    !databaseIdPattern.test(target) ||
    typeof data.sourceChallenge !== "string" ||
    !challengePattern.test(data.sourceChallenge) ||
    typeof data.challenge !== "string" ||
    !challengePattern.test(data.challenge) ||
    !integer(data.capturedAt) ||
    typeof data.protectedDigest !== "string" ||
    !hashPattern.test(data.protectedDigest) ||
    !Array.isArray(data.releases)
  )
    throw new Error("Invalid restore scope or archive");
  const capturedAt = data.capturedAt;
  const releases = data.releases.map((row) => release(row, capturedAt));
  return {
    format: 2,
    environment,
    source,
    target,
    sourceChallenge: data.sourceChallenge,
    challenge: data.challenge,
    capturedAt,
    protectedDigest: data.protectedDigest,
    releases,
  };
}

async function verifySource(source: Query, archive: Archive) {
  const state = await readBoundary(source);
  if (
    state.phase !== "sealed" ||
    state.challenge !== archive.sourceChallenge ||
    state.databaseId !== archive.source ||
    archive.capturedAt !== state.sealedAt ||
    (await source(safeBackupSql, state.challenge, archive.source))[0]?.captured_at_ms !==
      archive.capturedAt ||
    (await protectedDigest(source)) !== archive.protectedDigest
  )
    throw new Error("Source snapshot is unverified");
}

function chunks(releases: Release[]) {
  return Array.from({ length: Math.ceil(releases.length / 50) }, (_, index) =>
    JSON.stringify(releases.slice(index * 50, (index + 1) * 50)),
  );
}

export async function stageRestore(
  source: Query,
  target: Query,
  archive: Archive,
  evidence: unknown,
) {
  await verifySource(source, archive);
  const state = await readBoundary(target);
  operatorEvidence(evidence, archive.environment, archive.target, state, "restore");
  if (archive.capturedAt > state.now) throw new Error("Future archive");
  if (state.challenge !== archive.challenge)
    assertChanged(
      await target(stageBoundarySql, archive.challenge, archive.target, archive.source),
    );
  else if (state.phase !== "restoring" || state.databaseId !== archive.target)
    throw new Error("Archive has already been consumed");
  for (const data of chunks(archive.releases))
    await target(mergeReleasesSql, archive.challenge, data);
}

export async function openPrepared(
  target: Query,
  environment: Environment,
  databaseId: string,
  evidence: unknown,
) {
  const state = await readBoundary(target);
  const checkedAt = operatorEvidence(evidence, environment, databaseId, state, "cutover");
  assertChanged(
    await target(openBoundarySql, "preparing", state.challenge, checkedAt, databaseId, ""),
  );
}

export async function openRestored(
  source: Query,
  target: Query,
  archive: Archive,
  evidence: unknown,
) {
  await verifySource(source, archive);
  const state = await readBoundary(target);
  const checkedAt = operatorEvidence(
    evidence,
    archive.environment,
    archive.target,
    state,
    "restore",
  );
  if (
    state.challenge !== archive.challenge ||
    archive.capturedAt > state.now ||
    (await protectedDigest(target)) !== archive.protectedDigest
  )
    throw new Error("Restored ledgers are unverified");
  for (const data of chunks(archive.releases)) {
    const [row] = await target(verifyReleasesSql, data);
    if (row?.missing !== 0) throw new Error("Restore is missing live releases");
  }
  assertChanged(
    await target(
      openBoundarySql,
      "restoring",
      archive.challenge,
      checkedAt,
      archive.target,
      archive.source,
    ),
  );
}
