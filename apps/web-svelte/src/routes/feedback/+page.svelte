<script lang="ts">
  import NoIndexHead from "#lib/components/NoIndexHead.svelte";
</script>

<NoIndexHead />
<main class="mx-auto w-full max-w-[1148px] px-6 [@media(max-width:650px)]:px-5 py-8">
  {#await import("#lib/components/feedback/FeedbackPage.svelte") then { default: FeedbackPage }}
    <FeedbackPage />
  {/await}
</main>
