<script lang="ts">
  import Content from "#lib/components/players/PublicPlayerPage.svelte";
  import type { PageProps } from "./$types";
  let { data }: PageProps = $props();
</script>

<Content {data} />
