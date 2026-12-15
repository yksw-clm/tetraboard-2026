import { env } from "cloudflare:workers";
import { tournamentPage } from "#lib/server/tournamentPages.ts";
import type { PageServerLoad } from "./$types";
export const trailingSlash = "ignore";
export const load = (async ({ setHeaders }) => {
  const { headers, content, shell } = await tournamentPage(env);
  setHeaders(headers);
  return { content, shell };
}) satisfies PageServerLoad;
