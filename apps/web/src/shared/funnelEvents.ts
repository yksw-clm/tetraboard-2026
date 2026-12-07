import {
  funnelEventContract,
  usagePageType,
  type FunnelEventInput,
} from "@tetraboard/protocol/funnel-events";
import { gameIds, type GameId } from "@tetraboard/protocol/games";
import { findPublicLegalPage } from "@tetraboard/protocol/legal-pages";
import type { DataRouter } from "react-router";

// 画面の操作が続いても送信が増えすぎないよう、1分あたりの件数を抑えます。
const windowMs = 60_000;
const maxPerWindow = 20;
let sentAt: number[] = [];

export function sendFunnelEvent(event: FunnelEventInput): void {
  try {
    const now = performance.now();
    sentAt = sentAt.filter((at) => now - at < windowMs);
    if (sentAt.length >= maxPerWindow) return;
    sentAt.push(now);
    const body = JSON.stringify(event);
    if (typeof navigator.sendBeacon === "function") {
      navigator.sendBeacon(funnelEventContract.url, new Blob([body], { type: "application/json" }));
    } else {
      void fetch(funnelEventContract.url, {
        method: funnelEventContract.method,
        headers: { "Content-Type": "application/json" },
        body,
        keepalive: true,
      }).catch(() => {});
    }
  } catch {
    // 計測の失敗で画面の操作に影響させません。
  }
}

export function resetFunnelEventsForTest(): void {
  sentAt = [];
}

function isExcludedPath(path: string): boolean {
  return Boolean(findPublicLegalPage(path)) || path === "/admin" || path.startsWith("/admin/");
}

/** 最初の画面は訪問の開始で数えるため、画面内でパスが変わったときだけ記録します。 */
export function startPageViews(router: DataRouter): () => void {
  let currentPath = router.state.location.pathname;
  return router.subscribe((state) => {
    if (state.navigation.state !== "idle") return;
    const path = state.location.pathname;
    if (path === currentPath) return;
    currentPath = path;
    if (isExcludedPath(path)) return;
    const page = usagePageType(path);
    const segments = path.split("/");
    const room =
      page === "room" && !state.errors
        ? (state.loaderData.room as { game?: GameId } | undefined)
        : undefined;
    const game = gameIds.find((id) => segments.includes(id)) ?? room?.game ?? null;
    sendFunnelEvent({ name: "page_viewed", page, game });
  });
}
