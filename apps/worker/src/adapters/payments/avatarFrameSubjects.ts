import type { AvatarFrameTarget } from "@tetraboard/protocol";
import { chatRetentionCutoff } from "@tetraboard/context-community";
import type { MatchParticipantIdentityRecord } from "@tetraboard/context-record";
import { z } from "zod";
import { resolveMatchParticipantsBatch } from "../record/matchProfiles";
import { validPublicProfileInput } from "../account/profilePolicy";

type RoomTarget = Extract<AvatarFrameTarget, { source: "room" | "result" }>;
const markers = (values: readonly unknown[]) => values.map(() => "?").join(",");
const unique = <T>(values: T[]) => [...new Set(values)];
const roomKey = ({ roomId, instanceId }: RoomTarget) => `${roomId}:${instanceId}`;
type MatchSubjects = MatchParticipantIdentityRecord & { roomId: string; instanceId: string };
const player = { id: z.uuid(), name: z.string() };
const participantsSchema = z
  .array(
    z.discriminatedUnion("kind", [
      z.object({ ...player, kind: z.literal("cpu") }),
      z.object({
        ...player,
        kind: z.literal("human"),
        accountId: z.string().min(1).nullable().default(null),
        retired: z.literal(true).optional(),
      }),
    ]),
  )
  .max(4);

function readRooms(
  env: Env,
  targets: AvatarFrameTarget[],
  matchesById: ReadonlyMap<string, MatchSubjects>,
) {
  const groups = new Map<string, RoomTarget[]>();
  for (const target of targets) {
    if (target.source !== "room" && target.source !== "result") continue;
    if (target.source === "result" && matchesById.has(target.matchId)) continue;
    const key = roomKey(target);
    const group = groups.get(key);
    if (group) group.push(target);
    else groups.set(key, [target]);
  }
  return Promise.all(
    [...groups].map(async ([key, group]) => {
      const { roomId, instanceId } = group[0]!;
      const matches = unique(
        group.flatMap((target) => (target.source === "result" ? [target.matchId] : [])),
      );
      const subjects = await env.GAME_ROOM.getByName(roomId)
        .readAvatarFrameSubjects(instanceId, matches)
        .catch(() => null);
      return [key, subjects] as const;
    }),
  ).then((results) => new Map(results));
}

async function readMatches(db: D1Database, ids: string[]) {
  const matches = new Map<string, MatchSubjects>();
  if (!ids.length) return matches;
  const rows = await db
    .prepare(
      `SELECT id, json_extract(record_json, '$.roomId') AS roomId,
        json_extract(record_json, '$.instanceId') AS instanceId,
        json_extract(record_json, '$.participants') AS participants
      FROM matches WHERE id IN (${markers(ids)})`,
    )
    .bind(...ids)
    .all<{ id: string; roomId: string; instanceId: string; participants: string | null }>();
  for (const { participants, ...row } of rows.results) {
    const parsed = participantsSchema.safeParse(participants && JSON.parse(participants));
    matches.set(row.id, { ...row, participants: parsed.success ? parsed.data : [] });
  }
  return matches;
}

async function readProfiles(db: D1Database, ids: string[]) {
  if (!ids.length) return new Map<string, string>();
  const rows = await db
    .prepare(
      `SELECT id, publicProfileId, username, name FROM user
      WHERE profileCompleted = 1 AND COALESCE(isAnonymous, 0) = 0
      AND publicProfileId IN (${markers(ids)})`,
    )
    .bind(...ids)
    .all<{ id: string; publicProfileId: string; username: string | null; name: string }>();
  return new Map(
    rows.results.filter(validPublicProfileInput).map((row) => [row.publicProfileId, row.id]),
  );
}

async function readChatAuthors(db: D1Database, ids: string[]) {
  if (!ids.length) return new Map<string, string>();
  const rows = await db
    .prepare(
      `SELECT m.id, m.tournament_id, m.account_id
      FROM lobby_chat_messages m JOIN lobby_chat_senders s ON s.account_id = m.account_id
      JOIN tournaments t ON t.public_id = m.tournament_id AND t.published = 1
      WHERE m.id IN (${markers(ids)}) AND m.sent_at_ms > ?`,
    )
    .bind(...ids, chatRetentionCutoff(Date.now()))
    .all<{ id: string; account_id: string; tournament_id: number }>();
  return new Map(rows.results.map((row) => [`${row.tournament_id}:${row.id}`, row.account_id]));
}

async function resolveMatchSubjects(
  db: D1Database,
  matches: Map<string, MatchSubjects>,
  rooms: Awaited<ReturnType<typeof readRooms>>,
) {
  const records = [...matches.values()].map((record) => ({ record }));
  const pending = new Map<string, { record: MatchSubjects }>();
  for (const [key, room] of rooms) {
    if (room?.result && !matches.has(room.result.id)) {
      const entry = { record: room.result };
      pending.set(key, entry);
      records.push(entry);
    }
  }
  await resolveMatchParticipantsBatch(db, records);
  for (const { record } of records) {
    if (matches.has(record.id)) matches.set(record.id, record);
  }
  return pending;
}

async function readMatchAndRoomSubjects(env: Env, targets: AvatarFrameTarget[]) {
  const db = env.APP_DB;
  const ids = unique(targets.flatMap((target) => ("matchId" in target ? [target.matchId] : [])));
  const matches = await readMatches(db, ids);
  const rooms = await readRooms(env, targets, matches);
  const missing = unique(
    targets.flatMap((target) =>
      target.source === "result" &&
      !matches.has(target.matchId) &&
      rooms.get(roomKey(target))?.result?.id !== target.matchId
        ? [target.matchId]
        : [],
    ),
  );
  // D1 への公開後に DO の保存待ちが消えたときは、D1 をもう一度確認します。
  for (const [id, record] of await readMatches(db, missing)) matches.set(id, record);
  const pending = await resolveMatchSubjects(db, matches, rooms);
  return { matches, rooms, pending };
}

export async function resolveAvatarFrameSubjects(env: Env, targets: AvatarFrameTarget[]) {
  const db = env.APP_DB;
  const [profiles, authors, { matches, rooms, pending }] = await Promise.all([
    readProfiles(
      db,
      unique(targets.flatMap((target) => (target.source === "profile" ? [target.profileId] : []))),
    ),
    readChatAuthors(
      db,
      unique(targets.flatMap((target) => (target.source === "chat" ? [target.messageId] : []))),
    ),
    readMatchAndRoomSubjects(env, targets),
  ]);
  return targets.map((target): string | undefined => {
    switch (target.source) {
      case "profile":
        return profiles.get(target.profileId);
      case "chat":
        return authors.get(`${target.tournamentId}:${target.messageId}`);
      case "room":
        return rooms.get(roomKey(target))?.seats.find((seat) => seat.playerId === target.playerId)
          ?.accountId;
      case "match":
      case "result": {
        const record = matches.get(target.matchId);
        const pendingRecord =
          target.source === "result" ? pending.get(roomKey(target))?.record : undefined;
        if (
          record &&
          target.source === "result" &&
          (record.roomId !== target.roomId || record.instanceId !== target.instanceId)
        )
          return;
        const participants =
          record?.participants ??
          (pendingRecord?.id === target.matchId ? pendingRecord.participants : []);
        const player = participants.find((p) => p.id === target.playerId);
        return player?.kind === "human" && !player.retired
          ? (player.accountId ?? undefined)
          : undefined;
      }
    }
  });
}
