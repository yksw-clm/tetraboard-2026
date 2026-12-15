<script lang="ts">
  import { untrack } from "svelte";
  import Modal from "../ui/Modal.svelte";
  import type { AppTheme } from "../../appTheme.ts";
  import FeedbackForm from "./FeedbackForm.svelte";
  import { createFeedback, type FeedbackContext } from "./feedback.svelte.ts";

  let {
    open = $bindable(),
    context,
    theme,
  }: { open: boolean; context: FeedbackContext; theme?: AppTheme } = $props();
  const feedback = createFeedback(untrack(() => context));
</script>

{#if open}
  <div class="contents text-left">
    <Modal bind:open title="不具合・ご意見" busy={feedback.busy} {theme}>
      <FeedbackForm {feedback} />
    </Modal>
  </div>
{/if}
