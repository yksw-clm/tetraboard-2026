<script lang="ts">
  import { session } from "#lib/client/session.svelte.ts";
  import Seo from "#lib/components/Seo.svelte";
  import type { PageProps } from "./$types";

  // 共通の殻を確かめるための試しのページ。本番ではサーバーの Worker へ渡す（hooks.server.ts）。
  let { data }: PageProps = $props();
</script>

<Seo
  origin={data.origin}
  indexable={data.indexable}
  title="殻の確認 | TetraBoard"
  description="SvelteKit の画面の共通の殻を確かめるための開発用のページです。"
  path="/_web/dev/shell"
  noindex
/>

<h1>殻の確認</h1>
<p>ログイン状態: {session.current.status}</p>
<ul>
  <li><a href="/_web/dev/shell/next">画面の中の遷移（page_viewed）</a></li>
  <li><a href="/_web/dev/not-found">404 のページ</a></li>
</ul>
