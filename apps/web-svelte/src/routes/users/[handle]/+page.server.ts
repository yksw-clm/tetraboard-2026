import { env } from "cloudflare:workers";
import { playerPage } from "#lib/server/player.ts";
import type { PageServerLoad } from "./$types";

export const trailingSlash = "ignore";
export const load = (({ url, setHeaders, params }) =>
  playerPage(env, setHeaders, url, params)) satisfies PageServerLoad;
