import adapter from "@sveltejs/adapter-cloudflare";
import { sveltekit } from "@sveltejs/kit/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";
import { initialJsBudget } from "./build/initialJsBudget.ts";

export default defineConfig({
  // 盤の見本やロビーからも使う殻の部品が細かく分割されると、全ページで殻の圧縮後のサイズが増えます。
  environments: {
    client: {
      build: {
        rolldownOptions: {
          output: {
            codeSplitting: {
              groups: [
                {
                  name: "shell-ui",
                  test: /\/src\/lib\/components\/(?:(?:BrandLogo|SiteFooter|ui\/(?:Avatar|Button|Popup|Toast))\.svelte|ui\/(?:focus|positionPopup)\.ts)$/,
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
