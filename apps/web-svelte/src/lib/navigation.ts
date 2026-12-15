import { practiceGameForPath, type GameId } from "@tetraboard/protocol/games";
import { publicLegalPages } from "@tetraboard/protocol/legal-pages";
import { gameDefinition } from "./games.ts";
import { rulesGameForNavigation } from "./client/lastLobbyGame.ts";
import type { SessionState } from "./client/session.ts";

export const home = "/";
export const login = "/login";
export const updatesLink = { href: "/updates", label: "お知らせ" };
export const footerLinks = [{ href: "/feedback", label: "不具合・ご意見" }, updatesLink];
export const legalLinks = publicLegalPages;
export const tournamentPath = (id: number) => `/tournaments/${id}`;
export function isGameViewPath(path: string) {
  return (
    practiceGameForPath(path) !== undefined ||
    /^\/(?:rooms|matches)\/[^/]+\/?$|^\/account\/matches\/[^/]+\/?$/.test(path)
  );
}
export function accountPath(state: SessionState) {
  if (state.status === "signed-out") return login;
  return state.status === "signed-in" && !state.user.profileCompleted
    ? "/account/setup"
    : "/account";
}
export function accountItems(state: SessionState) {
  if (state.status !== "signed-in") return [];
  const items: { value: string; label: string; keepOpen?: boolean }[] = [
    { value: accountPath(state), label: "マイページ" },
  ];
  if (!state.user.isGuest) {
    if (state.user.profileCompleted)
      items.push({ value: "/account/settings", label: "アカウント設定" });
    items.push({ value: "logout", label: "ログアウト", keepOpen: true });
  }
  return items;
}
export function siteNavigation(
  pathname: string,
  last: GameId,
  state: SessionState,
  mobile: boolean,
) {
  if (isGameViewPath(pathname)) return [];
  const path = pathname.replace(/\/$/, "");
  const game = gameDefinition(rulesGameForNavigation(path) ?? last);
  return [
    { href: home, label: "ホーム", icon: "home", active: pathname === home },
    { href: "/posts", label: "掲示板", icon: "chat", active: path === "/posts" },
    { href: game.href, label: game.name, icon: "game", active: path === game.href, game },
    ...(mobile
      ? [
          {
            href: accountPath(state),
            label: "アカウント",
            icon: "user" as const,
            active: pathname.startsWith("/account") || pathname === login,
          },
        ]
      : []),
  ] as const;
}

/** ルート ID がないときは SvelteKit がページ全体を読み込みます。 */
export function shouldReloadPage(
  routeId: string | null,
  passThroughRouteIds: readonly string[],
): boolean {
  return routeId !== null && passThroughRouteIds.includes(routeId);
}
