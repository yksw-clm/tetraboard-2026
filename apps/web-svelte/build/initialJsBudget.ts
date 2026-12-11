import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { brotliCompressSync, constants } from "node:zlib";
import type { Plugin } from "vite";
import { pageBudgetsKiB, pageKind } from "./pageBudgets.ts";

const bytesPerKiB = 1024;

type ServerManifest = {
  client: { imports: string[] };
  nodes: (() => Promise<{ imports?: string[] }>)[];
  routes: { id: string; page: { layouts: (number | undefined)[]; leaf: number } | null }[];
};

/**
 * ページごとに、SvelteKit が HTML で先読みさせる JS（入口と、そのページのレイアウトとページのノード）を
 * Brotli（品質 11）で数え、予算を超えたらビルドを失敗させます。
 * ルートがないときも、入口とルートのレイアウトとエラーページを「(base)」として公開ページの予算で数えます。
 */
export function initialJsBudget(): Plugin {
  let root = process.cwd();
  return {
    name: "initial-js-budget",
    apply: "build",
    configResolved(config) {
      root = config.root;
    },
    buildApp: {
      // SvelteKit と adapter の出力が揃った後に数えます。
      order: "post",
      async handler() {
        const output = resolve(root, ".svelte-kit/output");
        const manifest = (
          (await import(pathToFileURL(join(output, "server/manifest.js")).href)) as {
            manifest: ServerManifest;
          }
        ).manifest;
        const nodeImports = await Promise.all(
          manifest.nodes.map(async (load) => (await load()).imports ?? []),
        );
        const sizes = new Map<string, number>();
        const sizeOf = (file: string) => {
          let size = sizes.get(file);
          if (size === undefined) {
            size = brotliCompressSync(readFileSync(join(output, "client", file)), {
              params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
            }).byteLength;
            sizes.set(file, size);
          }
          return size;
        };
        const pages = manifest.routes.flatMap((route) =>
          route.page
            ? [
                {
                  name: route.id,
                  kind: pageKind(route.id),
                  nodes: [...route.page.layouts, route.page.leaf].filter(
                    (node): node is number => node !== undefined,
                  ),
                },
              ]
            : [],
        );
        pages.push({ name: "(base)", kind: "public", nodes: [0, 1] });

        const violations: string[] = [];
        for (const page of pages) {
          const files = new Set(manifest.client.imports);
          for (const node of page.nodes)
            for (const file of nodeImports[node] ?? []) files.add(file);
          let bytes = 0;
          for (const file of files) bytes += sizeOf(file);
          const budget = pageBudgetsKiB[page.kind];
          const report = `${page.name} (${page.kind}): ${(bytes / bytesPerKiB).toFixed(2)} KiB / ${budget} KiB`;
          console.info(`Initial JS (Brotli): ${report}`);
          if (bytes > budget * bytesPerKiB) violations.push(report);
        }
        if (violations.length)
          throw new Error(`Initial JS budget exceeded:\n${violations.join("\n")}`);
      },
    },
  };
}
