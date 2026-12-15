<script lang="ts">
  import BoardPage from "#lib/components/posts/BoardPage.svelte";
  import type { PageProps } from "./$types";
  let { data }: PageProps = $props();
</script>

<BoardPage {data} />
