<script lang="ts">
  import Button from "../ui/Button.svelte";
  let {
    finishing,
    failure,
    retry,
  }: { finishing: boolean; failure: "retry" | "reload" | null; retry: () => void } = $props();
</script>

{#if failure || finishing}
  <div class="max-w-xs rounded-xl bg-surface p-2 text-center text-xs shadow-md">
    {#if !failure}
      <p role="status">残りの対局を進めています…</p>
    {:else}
      <div class="flex flex-col items-center gap-2" role="alert">
        {#if failure === "reload"}
          CPUを読み込めませんでした。アプリが更新された可能性があります。
          <Button size="compact" class="pointer-events-auto" onclick={() => location.reload()}>
            再読み込み
          </Button>
        {:else}
          CPUが着手できませんでした。
          <Button size="compact" class="pointer-events-auto" onclick={retry}>再試行</Button>
        {/if}
      </div>
    {/if}
  </div>
{/if}
