import { execFileSync } from "node:child_process";
import adapter from "@sveltejs/adapter-cloudflare";
import { sveltekit } from "@sveltejs/kit/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";
import { practiceWorkerChunks } from "./build/practiceWorkerChunks.ts";
import { initialJsBudget } from "./build/initialJsBudget.ts";

const revision =
  process.env.VITE_APP_REVISION ??
  execFileSync("git", ["rev-parse", "--short=12", "HEAD"], { encoding: "utf8" }).trim();

export default defineConfig({
  define: { "import.meta.env.VITE_APP_REVISION": JSON.stringify(revision) },
  // 遅延読み込みの画面と共用する殻の部品や本人確認の処理をまとめ、細かい分割で全ページの圧縮後のサイズが増えるのを防ぎます。
  environments: {
    client: {
      build: {
        rolldownOptions: {
          output: {
            codeSplitting: {
              groups: [
                {
                  name: "shell-ui",
                  test: (id) =>
                    id.endsWith("/src/params/practiceGame.ts") ||
                    /\/src\/lib\/(?:navigation|appTheme|games|pageShell|notifications\/centerContext)\.ts$/.test(
                      id,
                    ) ||
                    /\/src\/lib\/client\/(?:createUuid|visits|profileSetup|session(?:\.svelte)?)\.ts$/.test(
                      id,
                    ) ||
                    /\/src\/lib\/components\/(?:BrandLogo|SiteFooter|SiteHeader|SiteNavigation|InitialNavigation|ui\/(?:Icon|Avatar|Button|Toast))\.svelte$/.test(
                      id,
                    ),
                },
              ],
            },
          },
        },
      },
    },
  },
  build: {
    assetsInlineLimit: (file) => (file.includes("/assets/boards/") ? false : undefined),
  },
  worker: { plugins: () => [practiceWorkerChunks()] },
  optimizeDeps: { exclude: ["@jsquash/webp"] },
  plugins: [
    tailwindcss(),
    sveltekit({
      adapter: adapter(),
      // 自分のルートにないリクエストは、hooks.server.ts の handle がサーバーの Worker へそのまま渡す。
      // SvelteKit の Origin の検査は handle より前に動き、渡すべき API のリクエストまで 403 にするので外し、
      // 自分のルートの分だけ handle で検査する。
      csrf: { trustedOrigins: ["*"] },
    }),
    initialJsBudget(),
  ],
  server: { port: 5175, strictPort: true },
});
