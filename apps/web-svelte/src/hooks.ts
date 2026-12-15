import type { Reroute } from "@sveltejs/kit/hooks";

// `/…/index.html` を、そのページのルートに当てます。正規の URL への 308 は hooks.server.ts で返します。
// 自分のルートにないときは、元の URL のままサーバーの Worker へ渡ります。
export const reroute: Reroute = ({ url }) =>
  // 投稿番号の位置にある index.html は、Worker と同じく無効な番号です。
  url.pathname !== "/posts/index.html" && url.pathname.endsWith("/index.html")
    ? url.pathname.slice(0, -"index.html".length)
    : undefined;
