import { z } from "zod";
import { gameIdSchema } from "./gameSchemas";
import { gameIds } from "./games";

// ★（ゲームのお気に入り）は本人だけの印です。プロフィールの「お気に入りゲーム」とは別に持ちます。
export const gameFavoritesResponseSchema = z.object({
  games: z
    .array(gameIdSchema)
    .refine((games) => new Set(games).size === games.length)
    .transform((games) => gameIds.filter((game) => games.includes(game))),
});
export type GameFavoritesResponse = z.infer<typeof gameFavoritesResponseSchema>;
