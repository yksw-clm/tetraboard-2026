import { publicLegalPages } from "@tetraboard/protocol/legal-pages";

/**
 * サイトのメニュー（ヘッダー、スマホのメニュー）。紹介ページ（/）のヘッダーには出さない（オーナーの指示）。
 * 行き先が React のページでも Svelte のページでも、ページ全体を読み込み直す（設計文書の「並行期間の扱い」）。
 */
export const siteNavigation = [
  { href: "/lobby", label: "ロビー", icon: "home" },
  { href: "/games", label: "ゲーム一覧", icon: "grid" },
  { href: "/tournaments", label: "大会", icon: "cup" },
  { href: "/posts", label: "掲示板", icon: "board" },
] as const;

/** スマホのメニューの下の段。 */
export const accountNavigation = [
  { href: "/account", label: "マイページ" },
  // /preferences を出すタスクで行き先を替える（設計文書の「転送」）。
  { href: "/account/settings", label: "設定" },
  { href: "/feedback", label: "フィードバック" },
] as const;

export const officialXUrl = "https://x.com/tetraboard";

export const footerLinks = [
  ...publicLegalPages.map(({ path, label }) => ({ href: path, label })),
  { href: "/feedback", label: "フィードバック" },
] as const;

/** そのメニューの項目が今いるページか。下の階層（/games/four-shogi など）も含める。 */
export function isCurrentNavigation(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** ヘッダーの形。紹介ページ（/）はロゴと「ログイン」だけにする（オーナーの指示）。 */
export function headerVariant(routeId: string | null): "intro" | "site" {
  return routeId === "/" ? "intro" : "site";
}

/** ルート ID がないときは SvelteKit がページ全体を読み込みます。 */
export function shouldReloadPage(
  routeId: string | null,
  passThroughRouteIds: readonly string[],
): boolean {
  return routeId !== null && passThroughRouteIds.includes(routeId);
}
