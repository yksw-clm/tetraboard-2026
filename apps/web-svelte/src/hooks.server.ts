import { isIndexAlias } from "./hooks.ts";
import type { Handle } from "@sveltejs/kit/hooks";
import { env } from "cloudflare:workers";
import {
  isVisitHtmlResponse,
  shouldIssueAnalyticsCookie,
  withAnalyticsCookie,
} from "@tetraboard/protocol/visit-html";
import { parsePageReleases, shouldPassThrough } from "#lib/server/pageReleases.ts";
import { isCrossSiteSubmission } from "#lib/server/passThrough.ts";
import { canonicalPath, isProductionOrigin, webAnalyticsSnippet } from "#lib/server/site.ts";

export const handle: Handle = async ({ event, resolve }) => {
  const production = isProductionOrigin(env.APP_ORIGIN);
  // 自分のルートにないもの（/api、WebSocket、まだ移していない React のページ）と、公開スイッチがオフのページは、
  // Request をそのままサーバーの Worker へ渡し、応答もそのまま返す（ADR 0026）。
  // 試しのページも本番ではサーバーの Worker へ渡し、今と同じ 404 にする。
  if (
    (event.route.id === "/users/[handle]" && !/^\/users\/(?:@|%40)/.test(event.url.pathname)) ||
    shouldPassThrough(event.route.id, parsePageReleases(env.PAGE_RELEASES), production)
  )
    return env.API.fetch(event.request);
  if (isCrossSiteSubmission(event.request, event.url.origin))
    return new Response("Cross-site form submissions are forbidden", { status: 403 });

  const { pathname, search } = event.url;
  if (isIndexAlias(pathname) && !event.isDataRequest) {
    // 大会は静的ページと違い、サーバーの Worker でも index.html を受け付けません。
    if (event.route.id === "/tournaments" || event.route.id === "/tournaments/[id]")
      return env.API.fetch(event.request);
    const location = new URL(canonicalPath(pathname) + search, event.url);
    return Response.redirect(location.href, 308);
  }

  let response = await resolve(event, {
    transformPageChunk: production
      ? ({ html }) => html.replace("</head>", `${webAnalyticsSnippet}</head>`)
      : undefined,
  });
  if (
    isVisitHtmlResponse(event.request, response, pathname) &&
    shouldIssueAnalyticsCookie(event.request, pathname)
  )
    response = withAnalyticsCookie(response, crypto.randomUUID(), event.url);
  // 開発環境は HTTP と HTML の両方で検索の対象から外す（docs/runbooks/deploy.md）。
  if (
    !production &&
    !response.headers.has("X-Robots-Tag") &&
    response.headers.get("Content-Type")?.startsWith("text/html")
  )
    response.headers.set("X-Robots-Tag", "noindex, follow");
  return response;
};
