import { Hono } from "hono";
import { gameIds } from "@tetraboard/protocol/games";
import { usagePageType } from "@tetraboard/protocol/funnel-events";
import { visitContract } from "@tetraboard/protocol/visits";
import { visitInputSchema } from "@tetraboard/protocol/visit-schema";
import {
  browserIdFromRequest,
  isBrowserUserAgent,
  isExcludedVisitPath,
  isVisitHtmlResponse,
  shouldIssueAnalyticsCookie,
  withAnalyticsCookie,
} from "@tetraboard/protocol/visit-html";
import { normalizePublicAssetPath } from "../publicAssetPath";
import { classifyDevice, classifyReferrer, sanitizeUtm } from "./acquisition";
import { readBody } from "./readBody";
import { createUsageEventWriter } from "./writer";

export const visitRoutes = new Hono<{ Bindings: Env }>();
visitRoutes.on(visitContract.method, visitContract.path, async (c) => {
  c.header("Cache-Control", "no-store");
  if (c.req.header("Origin") !== c.env.APP_ORIGIN)
    return c.json({ message: "操作元を確認できません。" }, 403);
  const input = visitInputSchema.safeParse(await readBody(c.req.raw, visitContract.maxBodyBytes));
  if (!input.success) return c.body(null, 400);

  const ua = c.req.raw.headers.get("User-Agent");
  const browserId = browserIdFromRequest(c.req.raw);
  if (!isBrowserUserAgent(ua) || !browserId) return c.body(null, 204);

  const { path, referrerHost, utmSource, utmMedium, utmCampaign } = input.data;
  const assetPath = normalizePublicAssetPath(path) ?? path;
  if (isExcludedVisitPath(path) || isExcludedVisitPath(assetPath)) return c.body(null, 204);

  const referrer = classifyReferrer(referrerHost, new URL(c.req.url).hostname);
  const device = classifyDevice(ua);
  const pathSegments = assetPath.split("/");
  createUsageEventWriter(c.env.USAGE_EVENTS).write({
    name: "visit_started",
    isTest: false,
    browserId,
    accountId: "",
    page: usagePageType(assetPath),
    game: gameIds.find((id) => pathSegments.includes(id)) ?? null,
    referrerClass: referrer.category ?? "",
    referrerHost: referrer.host,
    utmSource: sanitizeUtm(utmSource),
    utmMedium: sanitizeUtm(utmMedium),
    utmCampaign: sanitizeUtm(utmCampaign),
    device: device === "mobile" ? "smartphone" : device === "tablet" ? "tablet" : "pc",
  });
  return c.body(null, 204);
});

export function withVisitHtml(request: Request, response: Response, path: string): Response {
  if (!isVisitHtmlResponse(request, response, path)) return response;
  const html = shouldIssueAnalyticsCookie(request, path)
    ? withAnalyticsCookie(response, crypto.randomUUID(), new URL(request.url))
    : response;
  if (response.status === 304 || !html.body) return html;

  const { name, content } = visitContract.meta;
  return new HTMLRewriter()
    .on("head", {
      element(element) {
        element.append(`<meta name="${name}" content="${content}">`, { html: true });
      },
    })
    .transform(html);
}
