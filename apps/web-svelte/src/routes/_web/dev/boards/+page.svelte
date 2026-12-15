<script lang="ts">
  import { onMount } from "svelte";
  import type { PageProps } from "./$types";
  import Seo from "#lib/components/Seo.svelte";
  import PageContainer from "#lib/components/ui/PageContainer.svelte";
  let { data }: PageProps = $props();
  let examples = $state<Promise<typeof import("./Examples.svelte")>>();
  onMount(() => {
    examples = import("./Examples.svelte");
  });
</script>

<Seo
  origin={data.origin}
  indexable={data.indexable}
  title="将棋の盤の確認 | TetraBoard"
  description="将棋と四人将棋の盤と駒を操作できる開発用のページです。"
  path="/_web/dev/boards"
  noindex
/>
<PageContainer>
  <h1>将棋と四人将棋の盤</h1>
  {#if examples}
    {#await examples then module}
      <module.default />
    {/await}
  {/if}
</PageContainer>
