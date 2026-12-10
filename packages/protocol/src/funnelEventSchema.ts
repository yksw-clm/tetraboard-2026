import { z } from "zod";
import { dailyPuzzleNumberSchema } from "./dailyPuzzles";
import { gameCapacity, gameCatalog } from "./games";
import { gameIdSchema as game } from "./gameSchemas";
import { roomModeSchema, type RoomError } from "./rooms";
import { tournamentGameSchema } from "./tournaments";
import {
  entryFailureReasons,
  localCpuAbandonmentReasons,
  localCpuCompletionReasons,
  localCpuMatchEntries,
  localCpuMaxDurationMs,
  localCpuMaxMoveCount,
  roomEntryIntents,
  tournamentCtaActions,
  tournamentCtaEntryStatuses,
  tournamentCtaPlacements,
  tournamentCtaStatuses,
  tournamentEntrySources,
  usagePageTypes,
  type EntryFailureReason,
  type FunnelEventInput,
} from "./funnelEvents";

const intent = z.enum(roomEntryIntents);
const localCpuMatchFields = {
  game,
  localMatchId: z.uuidv4(),
  cpuLevel: z.literal([1, 2]),
};
const localCpuMatchEndFields = {
  ...localCpuMatchFields,
  name: z.literal("local_cpu_match_ended"),
  moveCount: z.int().nonnegative().max(localCpuMaxMoveCount),
  durationMs: z.int().nonnegative().max(localCpuMaxDurationMs),
};
const tournamentEventFields = {
  game: tournamentGameSchema,
  tournamentId: z.int().positive(),
};
const tournamentCtaFields = {
  ...tournamentEventFields,
  placement: z.enum(tournamentCtaPlacements),
  status: z.enum(tournamentCtaStatuses),
};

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
  z
    .strictObject({
      ...localCpuMatchFields,
      name: z.literal("local_cpu_match_started"),
      entry: z.enum(localCpuMatchEntries),
      mode: roomModeSchema,
      cpus: z.literal([1, 3]),
    })
    .refine(({ game, cpus }) => cpus === gameCapacity(game) - 1, { path: ["cpus"] })
    .refine(({ game, mode }) => mode === "singles" || gameCatalog[game].hasModes, {
      path: ["mode"],
    }),
  z.discriminatedUnion("result", [
    z
      .strictObject({
        ...localCpuMatchEndFields,
        result: z.literal("completed"),
        reason: z.enum(localCpuCompletionReasons),
        rank: z.int().min(1).max(4),
      })
      .refine(({ game, rank }) => rank <= gameCapacity(game), { path: ["rank"] }),
    z.strictObject({
      ...localCpuMatchEndFields,
      result: z.literal("abandoned"),
      reason: z.enum(localCpuAbandonmentReasons),
      rank: z.null(),
    }),
  ]),
  z.strictObject({
    ...tournamentCtaFields,
    name: z.literal("tournament_cta_viewed"),
    entryStatus: z.enum(tournamentCtaEntryStatuses),
  }),
  z
    .strictObject({
      ...tournamentCtaFields,
      name: z.literal("tournament_cta_clicked"),
      action: z.enum(tournamentCtaActions),
    })
    .refine(({ status, action }) => action !== "join" || status === "active", { path: ["action"] }),
  z.strictObject({
    ...tournamentEventFields,
    name: z.literal("tournament_entered"),
    source: z.enum(tournamentEntrySources),
  }),
  ...(["tutorial_started", "tutorial_completed"] as const).map((name) =>
    z.strictObject({
      name: z.literal(name),
      game: z.literal("four-shogi"),
      source: z.enum(["auto", "button"]),
    }),
  ),
  z.strictObject({
    name: z.literal("daily_puzzle_opened"),
    number: dailyPuzzleNumberSchema,
    source: z.enum(["share", "direct"]),
  }),
  z.strictObject({
    name: z.literal("daily_puzzle_started"),
    number: dailyPuzzleNumberSchema,
    game,
  }),
  z.strictObject({
    name: z.literal("daily_puzzle_completed"),
    number: dailyPuzzleNumberSchema,
    clearedCount: z.int().nonnegative(),
  }),
  z.strictObject({
    name: z.literal("daily_puzzle_share_clicked"),
    number: dailyPuzzleNumberSchema,
  }),
]) satisfies z.ZodType<FunnelEventInput>;

// ルームAPIのエラー種別を増やしたら、失敗の理由にも足します。
export type MissingEntryFailureReason = Exclude<RoomError["error"], EntryFailureReason>;
const roomErrorsCovered: [MissingEntryFailureReason] extends [never] ? true : never = true;
void roomErrorsCovered;
