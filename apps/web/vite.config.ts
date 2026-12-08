import {
  gameChunks,
  gomokuBoardChunkGroup,
  practiceCpuChunkGroups,
  practiceCpuImplementation,
  practiceWorkerChunks,
} from "./build/gameChunks.ts";
import { initialJsBudget } from "./build/initialJsBudget.ts";
import { webpAssets } from "./build/webpAssets.ts";
import { webAnalytics } from "./build/webAnalytics.ts";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";
import { execFileSync } from "node:child_process";

const revision =
  process.env.VITE_APP_REVISION ??
  execFileSync("git", ["rev-parse", "--short=12", "HEAD"], { encoding: "utf8" }).trim();

// https://vite.dev/config/
export default defineConfig({
  define: { "import.meta.env.VITE_APP_REVISION": JSON.stringify(revision) },
  plugins: [
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    tailwindcss(),
    gameChunks(),
    initialJsBudget(),
    webpAssets(),
    webAnalytics(),
  ],
  optimizeDeps: { exclude: ["@jsquash/webp"] },
  worker: { plugins: () => [practiceWorkerChunks()] },
  build: {
    manifest: true,
    rolldownOptions: {
      treeshake: { moduleSideEffects: [{ test: practiceCpuImplementation, sideEffects: false }] },
      output: {
        codeSplitting: {
          // 初回に共通で読むモジュールをまとめ、遅延ルート追加時の細分化を抑えます。
          groups: [
            gomokuBoardChunkGroup,
            ...practiceCpuChunkGroups,
            { name: "initial-app", tags: ["$initial"] },
          ],
        },
      },
    },
    assetsInlineLimit(filePath) {
      if (/\/src\/assets\/lobby\/[^/]+\.webp$/.test(filePath)) return false;
    },
  },
  server: {
    host: "0.0.0.0",
    proxy: {
      "/admin": { target: "http://127.0.0.1:5174", ws: true },
      "/api": {
        target: "http://127.0.0.1:8787",
        changeOrigin: true,
        ws: true,
      },
    },
  },
});
