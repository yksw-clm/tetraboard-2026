import { publicProfileHeaderRoutes } from "./routes/profileHeaderRoutes";
import { adminGoogleReauthCode, adminGoogleReauthPath } from "@tetraboard/protocol";
import { registrationEntryRoutes } from "./usageEvents/registrationRoutes";
import { matchmakingRoutes } from "./routes/matchmaking";
import { notificationRoutes } from "./routes/notificationRoutes";
import { runScheduledMaintenance } from "./scheduledMaintenance";
import { guestLinkRoutes } from "./routes/guestLinkRoutes";
import { guestRoutes } from "./routes/guestRoutes";
import { generalLobbyRoutes } from "./routes/generalLobbyRoutes";
import { boardRoutes } from "./routes/boardRoutes";
import { roomAdminRoutes } from "./routes/roomAdminRoutes";
import { boardAdminRoutes } from "./routes/boardAdminRoutes";
import { lobbyChatRoutes } from "./routes/lobbyChatRoutes";
import { deletionRoutes } from "./routes/deletionRoutes";
import { legalRoutes } from "./routes/legalRoutes";
import { defaultGameId, gameCatalog } from "@tetraboard/protocol/games";
import { announcementRoutes, announcementAdminRoutes } from "./routes/announcementRoutes";
import { adminRoutes } from "./admin/routes";
import { adminIdentity, type AdminEnv } from "./admin/auth";
import { clientErrorRoutes } from "./usageEvents/clientErrors";
import { boardPreviewViewRoutes } from "./usageEvents/boardPreviewViews";
import { visitRoutes } from "./usageEvents/visit";
import { funnelEventRoutes } from "./usageEvents/funnelEvents";
import { healthzContract } from "@tetraboard/protocol";
import { paymentWebhookRoutes } from "./routes/paymentWebhookRoutes";
import { paymentAdminRoutes } from "./routes/paymentAdminRoutes";
import { paymentAccountRoutes } from "./routes/paymentAccountRoutes";
import { accountRoutes } from "./routes/accountRoutes";
import { withAccountSessionCookies } from "./adapters/account/auth";
import { registrationRoutes } from "./routes/registrationRoutes";
import { publicMatchRoutes } from "./routes/publicMatchRoutes";
import { matchRoutes } from "./routes/matchRoutes";
import { playerProfileRoutes } from "./routes/playerProfileRoutes";
import { avatarFrameRoutes } from "./routes/avatarFrameRoutes";
import { statsRoutes } from "./routes/statsRoutes";
import { badgeNotificationRoutes } from "./routes/badgeNotificationRoutes";
import { gameFavoriteRoutes } from "./routes/gameFavoriteRoutes";
import { dailyPuzzleRoutes } from "./routes/dailyPuzzleRoutes";
import { formationStatsRoutes } from "./routes/formationStatsRoutes";
import { rankingRoutes } from "./routes/rankingRoutes";
import { Hono } from "hono";
import { roomRoutes } from "./routes/roomRoutes";
import { feedbackRoutes } from "./routes/feedbackRoutes";
import { feedbackAdminRoutes } from "./routes/feedbackAdminRoutes";
import { servePublicAssets } from "./publicAssets";
import { normalizePublicAssetPath } from "./publicAssetPath";
import { tournamentRoutes, tournamentAdminRoutes } from "./routes/tournaments";
import { bodySizeLimit } from "./routes/bodySizeLimit";

export { CpuCapacity } from "./durableObjects/cpuCapacity";
export { GameRoom } from "./durableObjects/gameRoom/gameRoom";
export { MatchmakingCoordinator } from "./durableObjects/matchmakingCoordinator/coordinator";
export { TournamentCoordinator } from "./durableObjects/tournamentCoordinator/coordinator";

const api = new Hono<{ Bindings: Env }>();

api.on(healthzContract.method, healthzContract.path, (context) => {
  context.header("Cache-Control", "no-store");
  const response = healthzContract.response.parse({ status: "ok" });
  return context.json(response);
});

api.route("/", generalLobbyRoutes);
api.route("/", tournamentRoutes);
api.route("/", matchmakingRoutes);
api.route("/", tournamentAdminRoutes);
api.route("/", lobbyChatRoutes);
api.route("/", boardRoutes);
api.route("/", boardAdminRoutes);
api.route("/", roomAdminRoutes);
api.route("/", adminRoutes);
api.route("/", announcementRoutes);
api.route("/", announcementAdminRoutes);
api.route("/", feedbackAdminRoutes);
api.route("/", feedbackRoutes);
api.route("/", registrationEntryRoutes);
api.route("/", clientErrorRoutes);
api.route("/", visitRoutes);
api.route("/", boardPreviewViewRoutes);
api.route("/", funnelEventRoutes);
api.route("/", matchRoutes);
api.route("/", publicMatchRoutes);
api.route("/", statsRoutes);
api.route("/", badgeNotificationRoutes);
api.route("/", gameFavoriteRoutes);
api.route("/", dailyPuzzleRoutes);
api.route("/", notificationRoutes);
api.route("/", formationStatsRoutes);
api.route("/", playerProfileRoutes);
api.route("/", publicProfileHeaderRoutes);
api.route("/", avatarFrameRoutes);
api.route("/", rankingRoutes);
api.route("/", deletionRoutes);
api.route("/", legalRoutes);
api.route("/", registrationRoutes);
api.route("/", guestRoutes);
api.route("/", guestLinkRoutes);
api.route("/", paymentWebhookRoutes);
api.route("/", paymentAdminRoutes);
api.route("/", paymentAccountRoutes);
api.route("/", accountRoutes);
api.route("/", roomRoutes);

// 本番の同一オリジン配信と、既存のWorker直接アクセスを両方扱います。
const app = new Hono<{ Bindings: Env }>().route("/api", api).route("/", api);

app.notFound((context) => context.text("Not Found", 404));

const developmentOrigin = "https://dev.tetraboard.net";
const developmentWorkerHost = "tetraboard-dev.chaossi-lab.workers.dev";

// 開発環境の公開 URL は画面の Worker の dev.tetraboard.net（ADR 0026）。このWorkerの workers.dev を
// 直接開いた画面は転送し、API（Stripe の Webhook、player-bot など）と WebSocket はそのまま受けます。
function redirectDevelopmentPage(request: Request, url: URL, env: Env): Response | null {
  if (
    env.APP_ORIGIN !== developmentOrigin ||
    url.hostname !== developmentWorkerHost ||
    url.pathname === "/api" ||
    url.pathname.startsWith("/api/") ||
    (request.method !== "GET" && request.method !== "HEAD") ||
    request.headers.has("Upgrade")
  )
    return null;
  return Response.redirect(`${env.APP_ORIGIN}${url.pathname}${url.search}`, 308);
}

const worker = {
  async fetch(request: Request, env: Env, context: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (
      env.APP_ORIGIN === "https://tetraboard.net" &&
      (url.hostname === "tetraboard-2026.chaossi-lab.workers.dev" ||
        (url.hostname === "tetraboard.net" && url.protocol === "http:"))
    )
      return Response.redirect(`${env.APP_ORIGIN}${url.pathname}${url.search}`, 308);
    const developmentRedirect = redirectDevelopmentPage(request, url, env);
    if (developmentRedirect) return developmentRedirect;
    // 画面・画像はアセットへ渡し、APIだけをHonoで処理します。
    if (env.ASSETS && url.pathname !== "/api" && !url.pathname.startsWith("/api/")) {
      const assetPath = normalizePublicAssetPath(url.pathname);
      // /api が付かない旧チャットも、アセットのメソッド判定より先に404を返します。
      if (assetPath === null || /^\/lobby\/chat(?:\/reports)?\/?$/.test(assetPath)) {
        return new Response("Not Found", { status: 404, headers: { "Cache-Control": "no-store" } });
      }
      if (assetPath === "/admin" || assetPath.startsWith("/admin/")) {
        const identity = await adminIdentity(request, env as AdminEnv);
        const adminAsset = assetPath.startsWith("/admin/assets/");
        const needsGoogle =
          identity.status === 403 && identity.error.code === adminGoogleReauthCode && !adminAsset;
        if (identity.status === 401 || needsGoogle)
          return new Response(null, {
            status: 302,
            headers: {
              Location: `${env.APP_ORIGIN}${needsGoogle ? adminGoogleReauthPath : "/login?destination=admin"}`,
              "Cache-Control": "no-store",
            },
          });
        if (identity.status !== 200)
          return new Response(identity.error.message, {
            status: identity.status,
            headers: { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" },
          });
        const assetUrl = new URL(request.url);
        assetUrl.pathname = adminAsset ? assetPath : "/admin/index.html";
        const asset = await env.ASSETS.fetch(new Request(assetUrl, request));
        const headers = new Headers(asset.headers);
        headers.set("Cache-Control", "no-store");
        headers.set("X-Robots-Tag", "noindex, nofollow");
        return new Response(asset.body, { status: asset.status, headers });
      }
      if (url.pathname === "/profile")
        return Response.redirect(new URL("/account", request.url).toString(), 302);
      if (/^\/games\/game-[^/]+$/.test(url.pathname) || url.pathname === "/guest/name")
        return Response.redirect(
          new URL(gameCatalog[defaultGameId].lobbyPath, request.url).toString(),
          302,
        );
      return servePublicAssets(request, env.ASSETS, assetPath, env, context);
    }
    return app.fetch(request, env, context);
  },
  async scheduled(controller: ScheduledController, env: Env): Promise<void> {
    await runScheduledMaintenance(env, controller.scheduledTime);
  },
};

export default {
  ...worker,
  async fetch(request: Request, env: Env, context: ExecutionContext): Promise<Response> {
    const limited = await bodySizeLimit(request);
    if (limited instanceof Response) return limited;
    request = limited;
    const response = await withAccountSessionCookies(request, () =>
      worker.fetch(request, env, context),
    );
    if (env.APP_ORIGIN !== developmentOrigin || response.status === 101) return response;
    const result = new Response(response.body, response);
    result.headers.set("X-Robots-Tag", "noindex, nofollow");
    return result;
  },
};
