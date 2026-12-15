import { env } from "cloudflare:workers";
import { parsePageReleases, passThroughRouteIds } from "#lib/server/pageReleases.ts";
import { isProductionOrigin } from "#lib/server/site.ts";
import type { LayoutServerLoad } from "./$types";

// URL や Cookie に依存しないので、画面の中の遷移では読み直されない。
export const load: LayoutServerLoad = () => {
  const production = isProductionOrigin(env.APP_ORIGIN);
  return {
    origin: env.APP_ORIGIN,
    indexable: production,
    passThroughRouteIds: passThroughRouteIds(parsePageReleases(env.PAGE_RELEASES), production),
  };
};
