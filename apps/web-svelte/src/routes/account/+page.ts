import type { PageLoad } from "./$types";

// 訪問の目印と robots を初回 HTML に含める。本人確認は殻の起動後に行う。
export const load = (async ({
  setHeaders,
  url,
}: Pick<Parameters<PageLoad>[0], "setHeaders" | "url">) => {
  setHeaders({ "X-Robots-Tag": "noindex, follow" });
  return {
    loginProviderReturn:
      url.pathname === "/account" && url.searchParams.has("linkResult")
        ? (await import("#lib/client/loginProviders.ts")).loginProviderReturn(url.search)
        : null,
    shell: { ownMain: true, background: "lobby", homeLabel: "TetraBoard ロビー" },
  };
}) satisfies PageLoad;
