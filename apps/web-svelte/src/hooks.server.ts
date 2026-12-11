import type { Handle } from "@sveltejs/kit/hooks";
import { env } from "cloudflare:workers";
import { isCrossSiteSubmission, isPassThrough } from "#lib/server/passThrough.ts";

export const handle: Handle = async ({ event, resolve }) => {
  // 自分のルートにないもの（/api、WebSocket、まだ移していない React のページ）は、
  // Request をそのままサーバーの Worker へ渡し、応答もそのまま返す（ADR 0026）。
  if (isPassThrough(event.route.id)) return env.API.fetch(event.request);
  if (isCrossSiteSubmission(event.request, event.url.origin))
    return new Response("Cross-site form submissions are forbidden", { status: 403 });
  return resolve(event);
};
