import {
  releaseGroups,
  routeGroup,
  routeGroups,
  type ReleaseGroup,
  type RouteGroup,
} from "#lib/routeGroups.ts";

/**
 * ページの公開スイッチ。画面の Worker の変数 `PAGE_RELEASES`（wrangler.jsonc）から読む。
 * - まとまり（public / account / board）ごとに true で公開する
 * - `withheldRoutes` に書いたルート ID は、まとまりが公開でもサーバーの Worker へ渡す（ページ単位の巻き戻し）
 */
export type PageReleases = Record<ReleaseGroup, boolean> & { withheldRoutes: readonly string[] };

/** 変数がない、または形が違うときは、すべてオフ（今の React のページを出す）として扱う。 */
export function parsePageReleases(value: unknown): PageReleases {
  const source =
    typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  const withheld = Array.isArray(source.withheldRoutes) ? source.withheldRoutes : [];
  return {
    ...(Object.fromEntries(releaseGroups.map((group) => [group, source[group] === true])) as Record<
      ReleaseGroup,
      boolean
    >),
    withheldRoutes: withheld.filter((route): route is string => typeof route === "string"),
  };
}

/**
 * リクエストを画面の Worker で描画せず、URL もヘッダーも本文も変えずにサーバーの Worker へ渡すかを返します（ADR 0026）。
 * 渡すもの: 自分のルートにないもの（/api、WebSocket、まだ移していない React のページ）、
 * 公開スイッチがオフのまとまりと止めたページ、本番の試しのページ、表にないルート。
 */
export function shouldPassThrough(
  routeId: string | null,
  releases: PageReleases,
  production: boolean,
  groupOf: (routeId: string) => RouteGroup | undefined = routeGroup,
): boolean {
  if (routeId === null) return true;
  const group = groupOf(routeId);
  if (group === undefined) return true;
  if (group === "always") return false;
  if (group === "development") return production;
  if (releases.withheldRoutes.includes(routeId)) return true;
  return !releases[group];
}

export function passThroughRouteIds(
  releases: PageReleases,
  production: boolean,
  groups: Readonly<Record<string, RouteGroup>> = routeGroups,
): string[] {
  return Object.keys(groups).filter((id) =>
    shouldPassThrough(id, releases, production, (routeId) => groups[routeId]),
  );
}
