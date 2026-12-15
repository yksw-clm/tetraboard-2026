import { env } from "cloudflare:workers";
import { detailPage } from "#lib/server/posts.ts";
import type { PageServerLoad } from "./$types";

export const load = ((event) =>
  detailPage(env, event.setHeaders, event.url)) satisfies PageServerLoad;
