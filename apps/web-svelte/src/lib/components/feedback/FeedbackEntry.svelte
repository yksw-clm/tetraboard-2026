<script lang="ts">
  import Button from "../ui/Button.svelte";
  import type { AppTheme } from "../../appTheme.ts";
  import type { FeedbackContext } from "./feedback.svelte.ts";

  let { context, theme }: { context: FeedbackContext; theme?: AppTheme } = $props();
  let open = $state(false);
  let dialog = $state.raw<Promise<typeof import("./FeedbackDialog.svelte")>>();
  function show() {
    dialog ??= import("./FeedbackDialog.svelte");
    open = true;
  }
</script>

<Button appearance="quiet" size="compact" onclick={show}>不具合・ご意見</Button>
{#if dialog}
  {#await dialog then { default: FeedbackDialog }}
    <FeedbackDialog bind:open {context} {theme} />
  {/await}
{/if}
