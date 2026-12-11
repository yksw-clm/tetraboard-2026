import { env } from "cloudflare:workers";
import { isProductionOrigin } from "#lib/server/site.ts";
import type { LayoutServerLoad } from "./$types";

// URL や Cookie に依存しないので、画面の中の遷移では読み直されない。
export const load: LayoutServerLoad = () => ({
  origin: env.APP_ORIGIN,
  indexable: isProductionOrigin(env.APP_ORIGIN),
});
