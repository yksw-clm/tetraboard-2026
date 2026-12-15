import { env } from "cloudflare:workers";
import { updatesPage } from "#lib/server/updates.ts";
import type { PageServerLoad } from "./$types";

export const trailingSlash = "ignore";
export const load = (({ url, setHeaders, params }) =>
  updatesPage(env, setHeaders, url, params.id)) satisfies PageServerLoad;
