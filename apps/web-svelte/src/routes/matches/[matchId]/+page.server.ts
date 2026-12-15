import { env } from "cloudflare:workers";
import { publicMatchPage } from "#lib/server/match.ts";
import type { PageServerLoad } from "./$types";

export const trailingSlash = "ignore";
export const load = (({ url, setHeaders, params }) =>
  publicMatchPage(env, setHeaders, params.matchId, url)) satisfies PageServerLoad;
