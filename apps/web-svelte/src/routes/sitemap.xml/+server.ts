import { env } from "cloudflare:workers";
import { sitemap } from "#lib/server/sitemap.ts";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = ({ request }) => sitemap(request.method, env);
export const HEAD = GET;
