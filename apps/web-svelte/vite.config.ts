import adapter from "@sveltejs/adapter-cloudflare";
import { sveltekit } from "@sveltejs/kit/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";
import { initialJsBudget } from "./build/initialJsBudget.ts";

export default defineConfig({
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
