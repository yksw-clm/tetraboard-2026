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
  title="盤の確認 | TetraBoard"
  description="将棋、リバーシ、五目並べの盤と駒、石を操作できる開発用のページです。"
  path="/_web/dev/boards"
  noindex
/>
<PageContainer>
  <h1>盤と駒、石の確認</h1>
  {#if examples}
    {#await examples then module}
      <module.default />
    {/await}
  {/if}
</PageContainer>
