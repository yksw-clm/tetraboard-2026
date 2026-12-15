import { env } from "cloudflare:workers";
import { robots } from "#lib/server/sitemap.ts";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = ({ request }) => robots(request.method, env.APP_ORIGIN);
export const HEAD = GET;
