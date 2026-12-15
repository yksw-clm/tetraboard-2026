import { env } from "cloudflare:workers";
import { redirectMatchmaking } from "#lib/server/matchmaking.ts";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = ({ params, request }) =>
  redirectMatchmaking(params.gameId) ?? env.API.fetch(request);
