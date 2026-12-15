import { env } from "cloudflare:workers";
import { postsSitemap } from "#lib/server/sitemap.ts";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = ({ request }) => postsSitemap(request.method, env);
export const HEAD = GET;
