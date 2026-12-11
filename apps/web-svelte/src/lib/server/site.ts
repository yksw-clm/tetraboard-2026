export const productionOrigin = "https://tetraboard.net";

/** 検索の対象にするか、Web Analytics を入れるかは、公開 URL が本番かで決めます（設計文書の「OGP、sitemap、robots」）。 */
export function isProductionOrigin(origin: string): boolean {
  return origin === productionOrigin;
}

const webAnalyticsToken = "7c2843b0f00c4711a562009cbfa778bf";
export const webAnalyticsSnippet = `<!-- Cloudflare Web Analytics --><script type="module" src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token": "${webAnalyticsToken}"}'></script><!-- End Cloudflare Web Analytics -->`;

/** 本番では出さない、殻を確かめるための試しのページ。 */
export function isDevelopmentOnlyRoute(routeId: string | null): boolean {
  return routeId?.startsWith("/_web/dev/") ?? false;
}

/** `/…/index.html` と末尾のスラッシュを除いた正規のパス。 */
export function canonicalPath(pathname: string): string {
  const path = pathname.replace(/\/index\.html$/, "/");
  return path.length > 1 ? path.replace(/\/+$/, "") || "/" : path;
}
