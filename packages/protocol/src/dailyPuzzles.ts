import { z } from "zod";
import { gameIdSchema } from "./gameSchemas";

export const dailyPuzzleNumberSchema = z.int().positive();

export const dailyPuzzleResultInputSchema = z.strictObject({
  game: gameIdSchema,
  result: z.enum(["cleared", "gave_up"]),
});
export type DailyPuzzleResultInput = z.infer<typeof dailyPuzzleResultInputSchema>;

export const dailyPuzzleImportInputSchema = z.strictObject({
  results: z
    .array(
      dailyPuzzleResultInputSchema.extend({
        number: dailyPuzzleNumberSchema,
        finishedAtMs: z.int(),
      }),
    )
    .min(1)
    .max(600),
});
export type DailyPuzzleImportInput = z.infer<typeof dailyPuzzleImportInputSchema>;

export const dailyPuzzleRecordSchema = z.object({
  results: z.array(dailyPuzzleResultInputSchema),
  streak: z.int().nonnegative(),
  longestStreak: z.int().nonnegative(),
  clearedCount: z.int().nonnegative(),
  finishedCount: z.int().nonnegative(),
});
export type DailyPuzzleRecord = z.infer<typeof dailyPuzzleRecordSchema>;

export const dailyPuzzleImportResponseSchema = z.object({ record: dailyPuzzleRecordSchema });
export type DailyPuzzleImportResponse = z.infer<typeof dailyPuzzleImportResponseSchema>;

export const dailyPuzzleResponseSchema = z.object({
  number: dailyPuzzleNumberSchema,
  date: z.iso.date(),
  puzzles: z.array(z.object({ game: gameIdSchema, puzzle: z.unknown() })).length(6),
  record: dailyPuzzleRecordSchema.nullable(),
});
export type DailyPuzzleResponse = z.infer<typeof dailyPuzzleResponseSchema>;

export const dailyPuzzleStockResponseSchema = z.discriminatedUnion("enabled", [
  z.object({ enabled: z.literal(false) }),
  z.object({
    enabled: z.literal(true),
    remainingDays: z.int().nonnegative(),
    lastDate: z.iso.date().nullable(),
  }),
]);
export type DailyPuzzleStockResponse = z.infer<typeof dailyPuzzleStockResponseSchema>;
