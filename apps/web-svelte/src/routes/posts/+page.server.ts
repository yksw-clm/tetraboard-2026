import { env } from "cloudflare:workers";
import { timelinePage } from "#lib/server/posts.ts";
import type { PageServerLoad } from "./$types";

export const load = ((event) => timelinePage(env, event.setHeaders, null)) satisfies PageServerLoad;
