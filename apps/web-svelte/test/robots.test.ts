import { afterAll, beforeAll, expect, test } from "bun:test";
import { resolve } from "node:path";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { createServer, type ViteDevServer } from "vite";
import { productionOrigin } from "../src/lib/server/site.ts";
import { load as loadRules } from "../src/routes/games/four-shogi/rules/+page.ts";
import { load as loadGuide } from "../src/routes/how-to-play/+page.ts";

let server: ViteDevServer;
beforeAll(async () => {
  server = await createServer({
    root: resolve(import.meta.dirname, ".."),
    configFile: false,
    plugins: [
      svelte(),
      {
        name: "error-page-state",
        resolveId: (id) => (id === "$app/state" ? "\0$app/state" : null),
        load: (id) => (id === "\0$app/state" ? "export const page = { status: 404 }" : null),
      },
    ],
    server: { middlewareMode: true, ws: false, hmr: false, watch: null },
  });
});
afterAll(async () => {
  await server?.close();
});

async function renderHead(route: string, indexable: boolean, pageData = {}): Promise<string> {
  const page = await server.ssrLoadModule(`/src/routes${route}.svelte`);
  const { render } = await server.ssrLoadModule("svelte/server");
  const data = {
    ...pageData,
    origin: indexable ? productionOrigin : "https://dev.example.com",
    indexable,
  };
  const { head } = await render(page.default, { props: { data } });
  return head;
}

for (const [path, load] of [
  ["/games/four-shogi/rules", loadRules],
  ["/how-to-play", loadGuide],
] as const) {
  test(`${path} は開発環境で noindex、本番で index を指定する`, async () => {
    const route = `${path}/+page`;
    expect(await renderHead(route, false, load())).toContain(
      'name="robots" content="noindex,follow"',
    );
    expect(await renderHead(route, true, load())).toContain('name="robots" content="index,follow"');
  });
}

for (const route of [
  "/_web/dev/components/+page",
  "/_web/dev/shell/+page",
  "/_web/dev/shell/next/+page",
  "/+error",
]) {
  test(`${route} は検索対象のサイトでも noindex を指定する`, async () => {
    expect(await renderHead(route, true)).toContain('name="robots" content="noindex,follow"');
  });
}
