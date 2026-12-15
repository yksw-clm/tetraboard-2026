<script lang="ts">
  import Content from "#lib/components/updates/UpdatesPage.svelte";
  import type { PageProps } from "./$types";
  let { data }: PageProps = $props();
</script>

<Content {data} />
