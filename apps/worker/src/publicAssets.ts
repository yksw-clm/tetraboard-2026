import { legalHtml } from "./routes/legalHtml";
import { publicPlayerPagePathPattern, supporterPagesPublished } from "@tetraboard/protocol";
import { parseBoardPostNumber } from "@tetraboard/protocol/board";
import { boardPostPath } from "@tetraboard/protocol/board-presentation";
import {
  fourShogiRulesPath,
  gameCatalog,
  gameIds,
  isGameId,
  practiceGameForPath,
} from "@tetraboard/protocol/games";
import { findPublicLegalPage } from "@tetraboard/protocol/legal-pages";
import { serveRoomShareHtml } from "./roomShareHtml";
import { serveMatchShareHtml } from "./matchSharing/html";
import { withVisitHtml } from "./usageEvents/visit";
import { twitterClientCredentials } from "./adapters/account/twitterOAuth";
import { fetchLoginHtmlAsset, withLoginProviderMeta } from "./loginProviderHtml";
import { serveTournamentHtml, serveTournamentSitemap } from "./tournamentPages";
import { serveBoardHtml, serveBoardSitemap } from "./boardPages";
import { serveDailyHtml } from "./dailyPuzzleOgp/html";
import { serveDailyImage } from "./dailyPuzzleOgp/serve";

const boardTimelinePath = /^\/(?:games\/([^/]+)\/)?posts\/?$/;
const boardDetailPath = /^\/posts\/([^/]+)\/?$/;

const publicPagePaths = [
  ...gameIds.map((game) => gameCatalog[game].lobbyPath),
  fourShogiRulesPath,
  "/how-to-play",
];
const tournamentDetailPath = /^\/tournaments\/([1-9]\d*)\/?$/;

export function withoutIndexing(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("X-Robots-Tag", "noindex, follow");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function isSpaPath(path: string) {
  return (
    [
      "/index.html",
      "/login",
      "/account",
      "/account/setup",
      "/account/settings",
      // Premium の凍結中（ADR 0025）は 404 を返す。
      ...(supporterPagesPublished ? ["/account/supporter", "/supporter"] : []),
      "/account/deletion",
      "/feedback",
      "/updates",
      "/daily",
      "/tournaments",
      "/games/four-reversi/matchmaking",
      "/games/shogi/matchmaking",
    ].includes(path.replace(/\/$/, "")) ||
    practiceGameForPath(path) !== undefined ||
    /^\/(?:rooms|matches|updates)\/[^/]+\/?$/.test(path) ||
    /^\/daily\/\d+\/?$/.test(path) ||
    publicPlayerPagePathPattern.test(path) ||
    tournamentDetailPath.test(path) ||
    /^\/account\/matches\/[^/]+\/?$/.test(path)
  );
}

async function serveNotFoundAsset(request: Request, url: URL, assets: Fetcher) {
  url.pathname = "/404.html";
  const requestHeaders = new Headers(request.headers);
  requestHeaders.delete("If-None-Match");
  requestHeaders.delete("If-Modified-Since");
  const response = await assets.fetch(
    new Request(url, { method: request.method, headers: requestHeaders }),
  );
  const headers = new Headers(response.headers);
  headers.delete("ETag");
  headers.delete("Last-Modified");
  headers.set("Cache-Control", "no-store");
  headers.set("X-Robots-Tag", "noindex, follow");
  return new Response(request.method === "HEAD" ? null : response.body, { status: 404, headers });
}

async function serveSpaAsset(
  request: Request,
  assets: Fetcher,
  path: string,
  env?: Env,
  showX = false,
) {
  if (env) {
    const daily = /^\/daily(?:\/([1-9]\d*))?\/?$/.exec(path);
    if (daily && env.DAILY_PUZZLE_ENABLED === "true") {
      const response = await serveDailyHtml(
        request,
        assets,
        env,
        daily[1] ? Number(daily[1]) : undefined,
      );
      if (response) return response;
    }
    const tournament = tournamentDetailPath.exec(path);
    if (tournament || path.replace(/\/$/, "") === "/tournaments")
      return serveTournamentHtml(
        request,
        assets,
        env,
        tournament ? Number(tournament[1]) : undefined,
      );
    if (/^\/matches\/[^/]+\/?$/.test(path)) return serveMatchShareHtml(request, env, assets);
    if (/^\/rooms\/[^/]+\/?$/.test(path)) return serveRoomShareHtml(request, env, assets);
  }
  const url = new URL(request.url);
  url.pathname = "/app.html";
  return withoutIndexing(await fetchLoginHtmlAsset(new Request(url, request), assets, showX));
}

function rejectAssetRequest(request: Request, board: boolean) {
  const upgrade = request.headers.has("Upgrade");
  if (!upgrade && (request.method === "GET" || request.method === "HEAD")) return null;
  const headers = new Headers({ "Content-Type": "text/plain;charset=UTF-8" });
  if (board) headers.set("Cache-Control", "no-store");
  if (!upgrade) headers.set("Allow", "GET, HEAD");
  const message = upgrade ? "Not Found" : "Method Not Allowed";
  return withoutIndexing(
    new Response(request.method === "HEAD" ? null : message, {
      status: upgrade ? 404 : 405,
      headers,
    }),
  );
}

function redirectToPath(url: URL, path: string) {
  url.pathname = path;
  return Response.redirect(url.toString(), 308);
}

function serveBoardDetailAsset(request: Request, url: URL, assets: Fetcher, env?: Env) {
  const id = boardDetailPath.exec(url.pathname)?.[1] ?? "";
  // URL の区切り文字を展開せず、ASCII 数字の符号化だけを戻します。
  const number = parseBoardPostNumber(id.replace(/%3([0-9])/g, "$1"));
  if (number !== null) {
    const path = boardPostPath(number);
    if (url.pathname !== path) return redirectToPath(url, path);
  }
  return serveBoardHtml(request, assets, env, number);
}

async function dailyImageResponse(
  request: Request,
  url: URL,
  path: string,
  assets: Fetcher,
  env?: Env,
  context?: ExecutionContext,
): Promise<Response | null> {
  const dailyImage = /^\/daily\/([^/]+)\/og\.png$/.exec(path);
  if (dailyImage) {
    const raw = dailyImage[1]!;
    const response =
      env && /^[1-9]\d*$/.test(raw)
        ? await serveDailyImage(request, assets, env, Number(raw), context)
        : null;
    return response ?? serveNotFoundAsset(request, url, assets);
  }
  return null;
}

async function publicPageResponse(
  request: Request,
  url: URL,
  path: string,
  assets: Fetcher,
  showX: boolean,
): Promise<Response | null> {
  const publicPagePath = publicPagePaths.find(
    (page) => path === page || path === `${page}/` || path === `${page}/index.html`,
  );
  if (publicPagePath) {
    if (url.pathname !== publicPagePath) {
      url.pathname = publicPagePath;
      return Response.redirect(url.toString(), 308);
    }
    url.pathname = `${publicPagePath}/index.html`;
    const response = await fetchLoginHtmlAsset(new Request(url, request), assets, showX);
    return response.status < 400 ? response : withoutIndexing(response);
  }
  return null;
}

export async function servePublicAssets(
  request: Request,
  assets: Fetcher,
  path: string,
  env?: Env,
  context?: ExecutionContext,
): Promise<Response> {
  const url = new URL(request.url);
  const showX = Boolean(env && twitterClientCredentials(env));
  const html = (response: Response) =>
    withVisitHtml(request, withLoginProviderMeta(request, response, showX), path);
  const boardTimeline = boardTimelinePath.exec(path);
  const boardDetail = boardDetailPath.exec(path);
  const boardSitemap = path === "/sitemap-posts.xml";
  const rejection = rejectAssetRequest(
    request,
    Boolean(boardTimeline || boardDetail || boardSitemap),
  );
  if (rejection) return rejection;
  const dailyImage = await dailyImageResponse(request, url, path, assets, env, context);
  if (dailyImage) return dailyImage;
  if (boardTimeline)
    return !boardTimeline[1] || isGameId(boardTimeline[1])
      ? html(await serveBoardHtml(request, assets, env))
      : serveNotFoundAsset(request, url, assets);
  if (boardDetail) return html(await serveBoardDetailAsset(request, url, assets, env));
  if (boardSitemap && env?.APP_ORIGIN === "https://tetraboard.net")
    return serveBoardSitemap(request, env);
  const legalPage = findPublicLegalPage(path);
  if (legalPage) return html(await legalHtml(request, assets, legalPage.kind));
  if (path === "/index.html") return redirectToPath(url, "/");
  if (path === "/") {
    url.pathname = "/index.html";
    return html(await fetchLoginHtmlAsset(new Request(url, request), assets, showX));
  }
  const publicPage = await publicPageResponse(request, url, path, assets, showX);
  if (publicPage) return publicPage.status === 308 ? publicPage : html(publicPage);
  if (isSpaPath(path)) return html(await serveSpaAsset(request, assets, path, env, showX));
  if (
    path.startsWith("/assets/") ||
    path.startsWith("/four-shogi/formations/") ||
    ["/favicon.ico", "/apple-touch-icon.png", "/robots.txt", "/sitemap.xml"].includes(path)
  ) {
    url.pathname = path;
    const assetRequest = new Request(url, request);
    const response =
      env && path === "/sitemap.xml"
        ? await serveTournamentSitemap(assetRequest, assets, env)
        : await assets.fetch(assetRequest);
    if (response.status !== 404) return response;
  }
  return serveNotFoundAsset(request, url, assets);
}
