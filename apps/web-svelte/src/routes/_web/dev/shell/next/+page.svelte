<script lang="ts">
  import Seo from "#lib/components/Seo.svelte";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
</script>

<Seo
  origin={data.origin}
  indexable={data.indexable}
  title="殻の確認（遷移先） | TetraBoard"
  description="SvelteKit の画面の共通の殻を確かめるための開発用のページです。"
  path="/_web/dev/shell/next"
  noindex
/>

<h1>殻の確認（遷移先）</h1>
<p><a href="/_web/dev/shell">戻る</a></p>
