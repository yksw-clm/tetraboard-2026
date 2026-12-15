import type { Reroute } from "@sveltejs/kit/hooks";

// `/…/index.html` を、そのページのルートに当てます。正規の URL への 308 は hooks.server.ts で返します。
// 自分のルートにないときは、元の URL のままサーバーの Worker へ渡ります。
// 動的な値の位置にある index.html は各ページのルールで扱います。
export function isIndexAlias(path: string) {
  return (
    path.endsWith("/index.html") &&
    path !== "/posts/index.html" &&
    !/^\/(players|users|updates|matches|account\/matches)\//.test(path)
  );
}

export const reroute: Reroute = ({ url }) =>
  isIndexAlias(url.pathname) ? url.pathname.slice(0, -"index.html".length) : undefined;
