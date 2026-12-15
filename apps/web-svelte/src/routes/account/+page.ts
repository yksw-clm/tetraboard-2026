import type { PageLoad } from "./$types";

// 訪問の目印と robots を初回 HTML に含める。本人確認は殻の起動後に行う。
export const load: PageLoad = ({ setHeaders }) => {
  setHeaders({ "X-Robots-Tag": "noindex, follow" });
  return {
    shell: { ownMain: true, background: "lobby", homeLabel: "TetraBoard ロビー" },
  };
};
