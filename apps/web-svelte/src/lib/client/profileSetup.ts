import { fourShogiRulesPath, practiceGameForPath } from "@tetraboard/protocol/games";
import { findPublicLegalPage } from "@tetraboard/protocol/legal-pages";
import type { SessionState } from "./session.ts";

export const boardPagePathPattern =
  /^\/(?:games\/([^/]+)\/posts\/?(?:\?match=[0-9a-fA-F-]+&position=\d+)?|posts(?:\/([^/]+))?\/?)$/;

// React の AccountSession と同じく、未移行の URL もパスで判定する。
export function profileSetupPath(
  session: SessionState,
  url: { pathname: string; searchParams: Pick<URLSearchParams, "get" | "has"> },
  state: unknown,
) {
  if (session.status !== "signed-in" || session.user.profileCompleted) return;
  const { pathname: path, searchParams: params } = url;
  const normalized = path.replace(/\/$/, "");
  if (
    (normalized === "/account" &&
      (params.has("supporter") ||
        (state as { supporterCheckoutReturn?: boolean } | null)?.supporterCheckoutReturn ===
          true)) ||
    normalized === "/account/settings" ||
    practiceGameForPath(path) !== undefined ||
    findPublicLegalPage(path) ||
    [
      "/account/setup",
      "/",
      "/account/deletion",
      "/how-to-play",
      "/how-to-play/",
      "/supporter",
      "/supporter/",
      "/feedback",
    ].includes(path) ||
    normalized === fourShogiRulesPath ||
    /^\/tournaments\/[1-9]\d*\/?$/.test(path) ||
    boardPagePathPattern.test(path) ||
    /^\/updates(?:\/[^/]+)?\/?$/.test(path) ||
    /^\/matches\/[^/]+\/?$/.test(path) ||
    /^\/(?:players\/[^/]+|users\/(?:@|%40)[^/]*)\/?$/.test(path) ||
    (path === "/login" && params.get("destination") === "admin")
  )
    return;
  return params.has("guestMerge") ? "/account/setup?guestMerge=1" : "/account/setup";
}
