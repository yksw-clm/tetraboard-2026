import { gameCatalog, gameIds, type GameId } from "@tetraboard/protocol/games";
import { createUuid } from "./createUuid.ts";
export const returnKey = "tetraboard:registration-return";
// React 側でも登録復帰先の検証を行います。
function canReturnAfterLogin(path: string) {
  if (["/", "/supporter", "/posts", "/posts/"].includes(path)) return true;
  const detail = /^\/(?:tournaments\/([1-9]\d*)|posts\/([1-9]\d*)\/?)$/.exec(path);
  if (detail) return Number.isSafeInteger(Number(detail[1] ?? detail[2]));
  if (
    /^\/rooms\/\d{5}\?invite=[\da-f]{8}-[\da-f]{4}-[1-8][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(
      path,
    )
  )
    return true;
  return gameIds.some((id) => {
    const lobby = gameCatalog[id].lobbyPath;
    if (path === lobby) return true;
    if (!id.includes("gomoku") && path === lobby + "?matchmaking=1") return true;
    return (
      path.startsWith(lobby) &&
      /^\/posts\/?(?:\?match=[0-9a-fA-F-]+&position=\d+)?$/.test(path.slice(lobby.length))
    );
  });
}
export function beginLogin(entry: "mobile-navigation" | "account-menu", game: GameId | null) {
  const context = { id: createUuid(), entry, game };
  try {
    sessionStorage.setItem(
      "tetraboard:registration-analytics",
      JSON.stringify({ context, createdAtMs: Date.now() }),
    );
    const path = location.pathname + location.search;
    sessionStorage.removeItem(returnKey);
    if (canReturnAfterLogin(path))
      sessionStorage.setItem(
        returnKey,
        JSON.stringify({ path, createdAt: Date.now(), oauthStarted: false }),
      );
  } catch {
    /* 保存できなくても登録は続けます。 */
  }
  void fetch("/api/analytics/registration", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(context),
    keepalive: true,
  }).catch(() => {});
}
