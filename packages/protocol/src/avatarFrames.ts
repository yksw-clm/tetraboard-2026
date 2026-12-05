import { z } from "zod";
import { roomCodeSchema } from "./rooms";

const participant = { playerId: z.string().min(1).max(100) };
const room = { roomId: roomCodeSchema, instanceId: z.uuid() };
const avatarFrameTargetSchema = z.discriminatedUnion("source", [
  z.strictObject({ source: z.literal("profile"), profileId: z.uuid() }),
  z.strictObject({ source: z.literal("room"), ...room, ...participant }),
  z.strictObject({
    source: z.literal("room-chat"),
    ...room,
    matchId: z.uuid(),
    phase: z.enum(["playing", "finished"]),
    messageId: z.uuid(),
  }),
  z.strictObject({ source: z.literal("result"), ...room, ...participant, matchId: z.uuid() }),
  z.strictObject({ source: z.literal("match"), matchId: z.uuid(), ...participant }),
  z.strictObject({
    source: z.literal("chat"),
    messageId: z.uuid(),
    tournamentId: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  }),
]);

export type AvatarFrameTarget = z.infer<typeof avatarFrameTargetSchema>;
export const avatarFramesPath = "/avatar-frames";
export const avatarFramesHeader = "X-Tetraboard-Avatar-Frames";
export const avatarFramesHeaders = { [avatarFramesHeader]: "1" };
export const tiedWinnerAvatarFrames = "tied-winners";
export const avatarFramesBatchSize = 96;
export const avatarFrameRoomBatchSize = 32;
export const avatarFrameMaxAgeMs = 60_000;
export const avatarFrameRefreshMs = 45_000;
export const avatarFrameTimeoutMs = 10_000;
export const avatarFramesQuery = z
  .array(avatarFrameTargetSchema)
  .min(1)
  .max(avatarFramesBatchSize)
  .refine(
    (targets) =>
      new Set(
        targets.flatMap((target) =>
          "roomId" in target ? [`${target.roomId}:${target.instanceId}`] : [],
        ),
      ).size <= avatarFrameRoomBatchSize,
  );
export const avatarFrameSchema = z.literal("gold").optional().catch(undefined);
