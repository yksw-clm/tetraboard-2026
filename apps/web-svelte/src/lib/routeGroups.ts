import { publicLegalPages } from "@tetraboard/protocol/legal-pages";
import type { RouteId } from "$app/types";

/**
 * ページを本番へ出すまとまり（2026-12-13 のオーナーの決定）。まとまりごとに一度に本番へ出す。
 * 棋譜は公開範囲で分け、初回 JS の予算だけ盤面のあるページに合わせる。
 * - public: 公開ページ一式
 * - account: ログインして使うページ
 * - board: 盤面のあるページ（練習対局、ルーム）
 */
export const releaseGroups = ["public", "account", "board"] as const;
export type ReleaseGroup = (typeof releaseGroups)[number];

/**
 * ルートの扱い。まとまりのほかに、次の 2 つがある。
 * - always: 公開スイッチによらず画面の Worker が返す（死活確認など）
 * - development: 本番では出さない試しのページ（本番ではサーバーの Worker へ渡す）
 */
export type RouteGroup = ReleaseGroup | "always" | "development";

const legalRoutes = Object.fromEntries(
  publicLegalPages.map(({ path }) => [path, "public"]),
) as Record<(typeof publicLegalPages)[number]["path"], "public">;

/**
 * 各ルートがどのまとまりに属するかを決める、ただ 1 つの表。
 * ルートを足して表に書き忘れると、型の検査（`satisfies Record<RouteId, …>`）と
 * test/routeGroups.test.ts（src/routes のファイルと突き合わせる）が落ちる。
 */
export const routeGroups = {
  ...legalRoutes,
  "/": "public",
  "/games/[gameId=practiceGame]/practice": "board",
  "/login": "account",
  "/matches/[matchId]": "public",
  "/account/matches/[matchId]": "account",
  "/account": "account",
  "/account/settings": "account",
  "/account/deletion": "account",
  "/account/setup": "account",
  "/players/[profileId]": "public",
  "/users/[handle]": "public",
  "/feedback": "public",
  "/updates": "public",
  "/updates/[id]": "public",
  "/posts": "public",
  "/posts/[number]": "public",
  "/games/[gameId=lobbyGame]/posts": "public",
  "/tournaments": "public",
  "/tournaments/[id]": "public",
  "/robots.txt": "public",
  "/sitemap.xml": "public",
  "/sitemap-posts.xml": "public",
  "/games/[gameId=lobbyGame]": "public",
  "/games/[gameId=lobbyGame]/matchmaking": "public",
  "/games/four-shogi/rules": "public",
  "/how-to-play": "public",
  "/_web/healthz": "always",
  "/_web/dev/boards": "development",
  "/_web/dev/components": "development",
  "/_web/dev/not-found": "development",
  "/_web/dev/room-entry": "development",
  "/_web/dev/shell": "development",
  "/_web/dev/shell/next": "development",
} as const satisfies Record<RouteId, RouteGroup>;

export function routeGroup(routeId: string): RouteGroup | undefined {
  return Object.hasOwn(routeGroups, routeId)
    ? routeGroups[routeId as keyof typeof routeGroups]
    : undefined;
}
