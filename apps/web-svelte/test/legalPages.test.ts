import { afterAll, beforeAll, expect, test } from "bun:test";
import { resolve } from "node:path";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defaultGameId } from "@tetraboard/protocol/games";
import { publicLegalPages } from "@tetraboard/protocol/legal-pages";
import { legalDocuments, legalDocumentSignature } from "@tetraboard/protocol/privacy";
import { createServer, type ViteDevServer } from "vite";
import { gameThemes } from "../src/lib/appTheme.ts";
import { pageShell } from "../src/lib/pageShell.ts";
import { routeGroup } from "../src/lib/routeGroups.ts";

let server: ViteDevServer;
beforeAll(async () => {
  server = await createServer({
    root: resolve(import.meta.dirname, ".."),
    configFile: false,
    plugins: [svelte()],
    server: { middlewareMode: true, ws: false, hmr: false, watch: null },
  });
});
afterAll(async () => {
  await server?.close();
});

test("殻の既定ではフッターを隠し、開発用の見本では表示する", async () => {
  expect(pageShell()).toEqual({
    homeLabel: "TetraBoard 総合ロビー",
    theme: "default",
    background: "none",
    initialNavigation: false,
    ownMain: false,
    footer: false,
  });
  const { load } = await server.ssrLoadModule("/src/routes/_web/dev/shell/+page.ts");
  expect(pageShell(load().shell)).toEqual({ ...pageShell(), footer: true });
});

for (const { kind, path } of publicLegalPages) {
  test(`${path} は規約用の殻と HTTP ヘッダーを指定する`, async () => {
    const { load } = await server.ssrLoadModule(`/src/routes${path}/+page.server.ts`);
    const headers = new Headers();
    const { shell } = await load({
      setHeaders(values: Record<string, string>) {
        for (const [name, value] of Object.entries(values)) headers.set(name, value);
      },
    });
    expect(pageShell(shell)).toEqual({
      homeLabel: "TetraBoard ロビー",
      theme: gameThemes[defaultGameId],
      background: "lobby",
      initialNavigation: false,
      ownMain: false,
      footer: false,
    });
    expect(headers.get("Cache-Control")).toBe("no-store");
    expect(headers.get("X-Robots-Tag")).toBe("noindex, follow");
  });

  test(`${path} は公開ページで、SSR でタイトルと全文を返す`, async () => {
    expect(routeGroup(path)).toBe("public");
    const page = await server.ssrLoadModule(`/src/routes${path}/+page.svelte`);
    const { render } = await server.ssrLoadModule("svelte/server");
    const { head, body }: { head: string; body: string } = await render(page.default);
    const doc = legalDocuments[kind];
    expect(head).toContain(`<title>${doc.title} | TetraBoard</title>`);
    expect(head).toContain('name="robots" content="noindex,follow"');
    expect(head).toContain('property="og:site_name" content="TetraBoard"');
    expect(head).not.toMatch(/name="description"|rel="canonical"/);
    const elements: { tag: string; text: string; href: string | null }[] = [];
    await new HTMLRewriter()
      .on("h1, h2, p, a", {
        element(element) {
          elements.push({ tag: element.tagName, text: "", href: element.getAttribute("href") });
        },
        text(chunk) {
          const current = elements.at(-1);
          if (current) current.text += chunk.text;
        },
      })
      .transform(new Response(body))
      .text();

    const heading = (text: string) => ({ tag: "h2", text, href: null });
    const paragraph = (text: string) => ({ tag: "p", text, href: null });
    const anchor = (href: string, text: string) => ({ tag: "a", text, href });
    expect(
      elements.map((item) => (item.tag === "a" ? { ...item, text: item.text.trim() } : item)),
    ).toEqual([
      { tag: "h1", text: doc.title, href: null },
      paragraph(legalDocumentSignature(kind)),
      ...doc.sections.flatMap(([title, text, link]) => [
        heading(title),
        paragraph(text),
        ...(link ? [paragraph(""), anchor(link.href, link.label)] : []),
      ]),
      anchor("mailto:support@tetraboard.net", "support@tetraboard.net"),
      ...publicLegalPages.map((item) => anchor(item.path, item.label)),
      anchor("/", "ロビーへ"),
    ]);
  });
}
