import { z } from "zod";
import { gameIdSchema } from "./gameSchemas";

// 総合ロビーのゲームの一覧の材料。並べ方（★ → おすすめ → 遊ばれている順）は画面が組みます。
// 局数は返しません（数字を出さず「いま人気」の印だけにするため）。
export const lobbyGamesSchema = z.object({
  ranking: z.array(gameIdSchema),
  popularGameId: gameIdSchema.nullable(),
  recommendation: z.object({ gameId: gameIdSchema, basedOn: gameIdSchema }).nullable(),
  favorites: z.array(gameIdSchema),
});
export type LobbyGames = z.infer<typeof lobbyGamesSchema>;
