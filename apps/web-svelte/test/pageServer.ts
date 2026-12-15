import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { createServer, type ViteDevServer } from "vite";
import { productionOrigin as origin } from "../src/lib/server/site.ts";

export function createPageServer() {
  return createServer({
    root: resolve(import.meta.dirname, ".."),
    configFile: false,
    plugins: [
      tailwindcss(),
      svelte(),
      {
        name: "page-ssr",
        resolveId(id) {
          if (id === "cloudflare:workers") return "\0workers";
          if (id === "$app/state" || id === "$app/navigation") return "\0posts";
        },
        load(id) {
          if (id === "\0workers")
            return `export const env={APP_ORIGIN:"https://tetraboard.net",PAGE_RELEASES:{public:true},API:{fetch:()=>new Response("worker",{status:404})}}`;
          if (id === "\0posts")
            return `export const navigating={}; export const page={status:404,route:{id:"/posts/[number]"},url:new URL("https://tetraboard.net/posts/999"),data:{}};
            export function goto(){throw Error("SSR navigation")}
            export function beforeNavigate(){}
            export function afterNavigate(){}
            export function refreshAll(){}`;
        },
      },
    ],
    server: { middlewareMode: true, ws: false, hmr: false, watch: null },
  });
}
export async function renderRoute(server: ViteDevServer, path: string, data: object) {
  const { render } = await server.ssrLoadModule("svelte/server");
  const page = await server.ssrLoadModule("/src/routes/" + path + ".svelte");
  return render(page.default, { props: { data: { origin, indexable: true, ...data } } });
}
