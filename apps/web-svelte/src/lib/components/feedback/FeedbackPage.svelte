<script lang="ts">
  import FeedbackForm from "./FeedbackForm.svelte";
  import { createFeedback } from "./feedback.svelte.ts";

  const feedback = createFeedback({ page: "feedback", game: "all" });
</script>

<div class="mx-auto max-w-xl rounded-panel border border-line bg-white p-5 sm:p-8">
  <h1 class="mb-5 text-2xl font-bold">不具合・ご意見</h1>
  <FeedbackForm {feedback} />
</div>
<p class="mt-5 text-center">
  <a href="/" class="text-brand underline">ロビーへ戻る</a>
</p>
