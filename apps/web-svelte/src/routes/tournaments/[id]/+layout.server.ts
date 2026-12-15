import { env } from "cloudflare:workers";
import { error } from "@sveltejs/kit";
import { tournamentPage, validTournamentId } from "#lib/server/tournamentPages.ts";
import type { LayoutServerLoad } from "./$types";
export const load = (async ({ params, setHeaders }) => {
  const { headers, content, shell } = await tournamentPage(env, params.id);
  setHeaders(headers);
  if (!validTournamentId(params.id)) error(404);
  return { content, shell, id: Number(params.id) };
}) satisfies LayoutServerLoad;
