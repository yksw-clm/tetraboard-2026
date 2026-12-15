import { replayPage } from "#lib/server/match.ts";
import type { PageServerLoad } from "./$types";

export const trailingSlash = "ignore";
export const load = (({ url, setHeaders, params }) =>
  replayPage(setHeaders, params.matchId, url)) satisfies PageServerLoad;
