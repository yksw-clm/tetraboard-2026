// apps/web/src/shared/funnelEvents.ts を移したものです。送り先と本文は変えません。
import {
  funnelEventContract,
  usagePageType,
  type FunnelEventInput,
} from "@tetraboard/protocol/funnel-events";
import { gameIds } from "@tetraboard/protocol/games";
import { findPublicLegalPage } from "@tetraboard/protocol/legal-pages";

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

function isExcludedPath(path: string): boolean {
  return Boolean(findPublicLegalPage(path)) || path === "/admin" || path.startsWith("/admin/");
}

/**
 * 最初の画面は訪問の開始で数えるため、画面内でパスが変わったときだけ記録します。
 * ルームの画面を移すときは、React の側と同じく読み込んだルームのゲームも使います。
 */
export function pageViewed(fromPath: string | undefined, path: string): void {
  if (fromPath === undefined || fromPath === path || isExcludedPath(path)) return;
  const segments = path.split("/");
  sendFunnelEvent({
    name: "page_viewed",
    page: usagePageType(path),
    game: gameIds.find((id) => segments.includes(id)) ?? null,
  });
}
