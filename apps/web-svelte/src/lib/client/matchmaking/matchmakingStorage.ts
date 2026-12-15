import { matchmakingQueueReferenceSchema as schema } from "@tetraboard/protocol";
import type { MatchmakingGame } from "@tetraboard/protocol";
export function matchmakingScope(identity: string, game: MatchmakingGame, legacy = false) {
  return legacy ? `matchmaking:${identity}` : `matchmaking:${game}:${identity}`;
}

const key = (identity: string, game: MatchmakingGame, legacy = false) =>
  `tetraboard:${matchmakingScope(identity, game, legacy)}`;
export function readMatchmakingQueue(
  identity: string,
  game: MatchmakingGame = "four-reversi",
  legacy = false,
) {
  try {
    const parsed = schema.safeParse(
      JSON.parse(sessionStorage.getItem(key(identity, game, legacy)) ?? "null"),
    );
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
export function saveMatchmakingQueue(
  identity: string,
  value: ReturnType<typeof schema.parse>,
  game: MatchmakingGame = "four-reversi",
) {
  try {
    sessionStorage.setItem(key(identity, game), JSON.stringify(schema.parse(value)));
    if (readMatchmakingQueue(identity, game)?.operationId !== value.operationId) throw Error();
  } catch {
    throw Error("待機情報を保存できません。ブラウザの保存領域を確認してください。");
  }
}
export function clearMatchmakingQueue(
  identity: string,
  game: MatchmakingGame = "four-reversi",
  legacy = false,
) {
  try {
    sessionStorage.removeItem(key(identity, game, legacy));
  } catch {
    /* 有効期限でも回収します。 */
  }
}
