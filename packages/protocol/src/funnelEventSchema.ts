import { z } from "zod";
import { gameIds } from "./games";
import type { RoomError } from "./rooms";
import {
  entryFailureReasons,
  roomEntryIntents,
  usagePageTypes,
  type EntryFailureReason,
  type FunnelEventInput,
} from "./funnelEvents";

const game = z.enum(gameIds);
const intent = z.enum(roomEntryIntents);

export const funnelEventInputSchema = z.discriminatedUnion("name", [
  z.strictObject({
    name: z.literal("page_viewed"),
    page: z.enum(usagePageTypes),
    game: game.nullable(),
  }),
  z.strictObject({ name: z.literal("entry_opened"), intent, game }),
  z.strictObject({ name: z.literal("entry_submitted"), intent, game }),
  z.strictObject({
    name: z.literal("room_created"),
    intent: z.enum(["quick", "create"]),
    game,
    roomInstanceId: z.uuid(),
    cpus: z.int().min(0).max(3),
  }),
  z.strictObject({
    name: z.literal("room_joined"),
    intent: z.literal("join"),
    game,
    roomInstanceId: z.uuid(),
  }),
  z.strictObject({
    name: z.literal("entry_failed"),
    intent,
    game,
    reason: z.enum(entryFailureReasons),
  }),
]) satisfies z.ZodType<FunnelEventInput>;

// ルームAPIのエラー種別を増やしたら、失敗の理由にも足します。
export type MissingEntryFailureReason = Exclude<RoomError["error"], EntryFailureReason>;
const roomErrorsCovered: [MissingEntryFailureReason] extends [never] ? true : never = true;
void roomErrorsCovered;
