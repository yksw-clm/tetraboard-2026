<script lang="ts">
  import { onMount } from "svelte";
  import { syncVisits } from "#lib/components/posts/visits.svelte.ts";
  import { refreshAll } from "$app/navigation";
  import { page } from "$app/state";
  import Missing from "#lib/components/posts/Missing.svelte";
  onMount(() => {
    if (page.status !== 404) return;
    const raw = page.url.pathname.split("/")[2]?.replace(/%3([0-9])/g, "$1");
    const number = Number(raw);
    if (Number.isSafeInteger(number) && number > 0 && String(number) === raw)
      syncVisits(number, null);
  });
</script>

<svelte:head><title>TetraBoard</title><meta name="robots" content="noindex,follow" /></svelte:head>
<Missing retry={page.status === 503 ? refreshAll : undefined} />
