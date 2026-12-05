import {
  profileHeaderOperationIssuedAt,
  type ProfileHeaderOperation,
} from "@tetraboard/protocol/profile-header";
import { oauthStartedAfterOpen } from "../account/oauthWriteBoundary";
import { configuredEntitlementSql, configuredMembershipMode } from "./paymentMemberships";
import {
  databaseNow,
  paymentWritesOpen,
  registeredSupporterSql,
  supporterSessionSql,
  type SupporterIdentity,
} from "./supporterAccess";

export const profileHeaderPrefix = "profile-headers/";
export const validProfileHeaderKey = (key: string) =>
  /^profile-headers\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.webp$/.test(key);
const reservationLifetime = 10 * 60_000;
const maxClockSkew = 60_000;
const currentVersion = "(SELECT version FROM profile_headers WHERE account_id=?1)";

type HeaderOperation = {
  version: string;
  expected_version: string | null;
  viewer_ref: string;
  content_hash: string | null;
  object_key: string | null;
  state: "pending" | "current" | "retired";
};

export function readOwnProfileHeader(env: Env, { accountId, sessionId }: SupporterIdentity) {
  return env.APP_DB.prepare(
    `SELECT h.version, o.object_key IS NOT NULL AS hasImage,
      (${paymentWritesOpen(env)} AND ${configuredEntitlementSql("?1", "?3", databaseNow)}) AS canReplace
    FROM (SELECT 1) LEFT JOIN profile_headers h ON h.account_id=?1
    LEFT JOIN profile_header_operations o ON o.version=h.version AND o.account_id=h.account_id AND o.state='current'
    WHERE ${supporterSessionSql("?1", "?2")}`,
  )
    .bind(accountId, sessionId, membershipMode(env))
    .first<{ version: string | null; hasImage: number; canReplace: number | null }>();
}

function membershipMode(env: Env) {
  const livemode = configuredMembershipMode(env);
  return livemode === undefined ? null : Number(livemode);
}

export function readPublicProfileHeader(
  env: Env,
  accountId: string,
  profileId: string,
  generation: string | null,
) {
  const mode = membershipMode(env);
  if (mode === null) return null;
  return env.APP_DB.prepare(
    `SELECT o.object_key, o.public_generation FROM profile_headers h
    JOIN profile_header_operations o ON o.version=h.version AND o.account_id=h.account_id
    JOIN user u ON u.id=h.account_id
    WHERE h.account_id=?1 AND u.publicProfileId=?2
      AND o.state='current' AND o.object_key IS NOT NULL AND o.public_generation IS NOT NULL
      AND (?3 IS NULL OR o.public_generation=?3)
      AND ${registeredSupporterSql("h.account_id")}
      AND ${configuredEntitlementSql("h.account_id", "?4", databaseNow)}
      AND ${paymentWritesOpen(env)}`,
  )
    .bind(accountId, profileId, generation, mode)
    .first<{ object_key: string; public_generation: string }>();
}

type HeaderMutation = {
  env: Env;
  bindings: readonly [
    accountId: string,
    sessionId: string,
    operationId: string,
    expectedVersion: string | null,
    viewerRef: string,
    hash: string | null,
    mode: number | null,
  ];
};

const mutationAllowed = (env: Env) =>
  `${supporterSessionSql("?1", "?2")} AND ${paymentWritesOpen(env)}
   AND (?6 IS NULL OR (${configuredEntitlementSql("?1", "?7", databaseNow)}))`;

const pendingOperation = (env: Env) =>
  `o.account_id=?1 AND o.operation_id=?3 AND o.expected_version IS ?4
    AND o.viewer_ref=?5 AND o.content_hash IS ?6 AND o.version=?8
    AND o.state='pending' AND o.expires_at_ms > ${databaseNow}
    AND ${oauthStartedAfterOpen("o.created_at_ms", env.OAUTH_WRITE_DB_ID)}
    AND ${currentVersion} IS ?4 AND ${mutationAllowed(env)}`;

function findHeaderOperation({
  env,
  bindings: [accountId, sessionId, operationId],
}: HeaderMutation) {
  return env.APP_DB.prepare(
    `SELECT version, expected_version, viewer_ref, content_hash, object_key, state
    FROM profile_header_operations
    WHERE account_id=?1 AND operation_id=?3
      AND ${supporterSessionSql("?1", "?2")} AND ${paymentWritesOpen(env)}`,
  ).bind(accountId, sessionId, operationId);
}

async function reserveHeaderOperation(mutation: HeaderMutation) {
  const { env, bindings } = mutation;
  const hasImage = bindings[5] !== null;
  const issuedAt = profileHeaderOperationIssuedAt(bindings[2]);
  const key = hasImage ? `${profileHeaderPrefix}${crypto.randomUUID()}.webp` : null;
  const [, result] = await env.APP_DB.batch<HeaderOperation>([
    env.APP_DB.prepare(
      `INSERT INTO profile_header_operations
        (account_id, operation_id, viewer_ref, expected_version, content_hash,
         version, object_key, public_generation, state, created_at_ms, expires_at_ms)
      SELECT ?1,?3,?5,?4,?6,?8,?9,?10,'pending',${databaseNow},?11+${reservationLifetime}
      WHERE ${mutationAllowed(env)} AND ${currentVersion} IS ?4
        AND ?11 > ${databaseNow}-${reservationLifetime} AND ?11 <= ${databaseNow}+${maxClockSkew}
      ON CONFLICT(account_id, operation_id) DO NOTHING`,
    ).bind(...bindings, crypto.randomUUID(), key, hasImage ? crypto.randomUUID() : null, issuedAt),
    findHeaderOperation(mutation),
  ]);
  return result.results[0];
}

async function commitHeaderOperation(mutation: HeaderMutation, version: string) {
  const { env, bindings } = mutation;
  const db = env.APP_DB;
  // A repeated commit must preserve reservations that expect the already-current version.
  const [swapped, , latest] = await db.batch<HeaderOperation>([
    db
      .prepare(
        `INSERT INTO profile_headers (account_id, version)
      SELECT o.account_id, o.version FROM profile_header_operations o WHERE ${pendingOperation(env)}
      ON CONFLICT(account_id) DO UPDATE SET version=excluded.version`,
      )
      .bind(...bindings, version),
    db
      .prepare(
        `UPDATE profile_header_operations
      SET state=CASE WHEN version=?2 THEN 'current' ELSE 'retired' END
      WHERE account_id=?1 AND state IN ('current','pending') AND ${currentVersion}=?2
        AND (version=?2 OR expected_version IS NOT ?2)`,
      )
      .bind(bindings[0], version),
    findHeaderOperation(mutation),
  ]);
  return (
    swapped.meta.changes > 0 ||
    latest.results.some((row) => row.version === version && row.state === "current")
  );
}

function permitHeaderUpload(mutation: HeaderMutation, version: string) {
  const { env, bindings } = mutation;
  return env.APP_DB.prepare(
    `UPDATE profile_header_operations AS o
     SET writes_in_flight=writes_in_flight+1, write_lease_until_ms=${databaseNow}+${reservationLifetime}
     WHERE ${pendingOperation(env)} RETURNING 1`,
  )
    .bind(...bindings, version)
    .first();
}

async function headerUploadObject(bucket: R2Bucket, key: string) {
  const existing = await bucket.head(key);
  if (existing) return existing;
  // A recreated marker needs a fresh ETag so no older conditional write can match it.
  return (
    (await bucket.put(key, crypto.randomUUID(), {
      onlyIf: { etagDoesNotMatch: "*" },
      httpMetadata: { contentType: "text/plain" },
    })) ?? (await bucket.head(key))
  );
}

async function storeHeaderImage(
  mutation: HeaderMutation,
  operation: HeaderOperation,
  image: Uint8Array<ArrayBuffer>,
) {
  const key = operation.object_key;
  const hash = operation.content_hash;
  if (!key || !validProfileHeaderKey(key) || !hash)
    throw new Error("Profile header reservation missing its key or hash");
  if (!(await permitHeaderUpload(mutation, operation.version))) return false;

  const { env, bindings } = mutation;
  const bucket = env.OBJECT_STORAGE;
  const storedImage = (file: R2Object | null) =>
    file?.httpMetadata?.contentType === "image/webp" && file.customMetadata?.sha256 === hash;
  try {
    const object = await headerUploadObject(bucket, key);
    if (storedImage(object)) return true;
    if (object?.httpMetadata?.contentType !== "text/plain") return false;
    const permitted = await env.APP_DB.prepare(
      `SELECT 1 FROM profile_header_operations o WHERE ${pendingOperation(env)}`,
    )
      .bind(...bindings, operation.version)
      .first();
    if (!permitted) return false;

    // Deleting the marker revokes the permission to store bytes, even after a Worker stops.
    const stored = await bucket.put(key, image, {
      onlyIf: { etagMatches: object.etag },
      httpMetadata: { contentType: "image/webp" },
      customMetadata: { sha256: hash },
      sha256: hash,
    });
    return Boolean(stored) || storedImage(await bucket.head(key));
  } finally {
    await env.APP_DB.prepare(
      `UPDATE profile_header_operations SET writes_in_flight=writes_in_flight-1
      WHERE account_id=?1 AND version=?2 AND writes_in_flight>0`,
    )
      .bind(bindings[0], operation.version)
      .run();
  }
}

export async function applyProfileHeaderOperation(
  env: Env,
  identity: SupporterIdentity,
  input: ProfileHeaderOperation,
  image: Uint8Array<ArrayBuffer> | null,
  decode: (image: Uint8Array<ArrayBuffer>) => Promise<boolean>,
): Promise<"saved" | "conflict" | "forbidden" | "invalid_image"> {
  const hash = image
    ? Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", image)), (byte) =>
        byte.toString(16).padStart(2, "0"),
      ).join("")
    : null;
  const mutation: HeaderMutation = {
    env,
    bindings: [
      identity.accountId,
      identity.sessionId,
      input.operationId,
      input.version,
      input.viewerRef,
      hash,
      membershipMode(env),
    ],
  };
  let operation = await findHeaderOperation(mutation).first<HeaderOperation>();
  if (!operation) {
    const own = await readOwnProfileHeader(env, identity);
    if (!own || (image && !own.canReplace)) return "forbidden";
    const issuedAt = profileHeaderOperationIssuedAt(input.operationId);
    const now = Date.now();
    if (
      own.version !== input.version ||
      issuedAt <= now - reservationLifetime ||
      issuedAt > now + maxClockSkew
    )
      return "conflict";
    if (image && !(await decode(image))) return "invalid_image";
    operation = await reserveHeaderOperation(mutation);
    if (!operation) return "conflict";
  }
  if (
    operation.viewer_ref !== input.viewerRef ||
    operation.expected_version !== input.version ||
    operation.content_hash !== hash
  )
    return "conflict";
  if (operation.state === "current") return "saved";
  if (operation.state !== "pending") return "conflict";

  if (image && !(await storeHeaderImage(mutation, operation, image))) {
    const latest = await findHeaderOperation(mutation).first<HeaderOperation>();
    return latest?.version === operation.version && latest.state === "current"
      ? "saved"
      : "conflict";
  }
  return (await commitHeaderOperation(mutation, operation.version)) ? "saved" : "conflict";
}
