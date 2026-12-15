<script lang="ts">
  import { refreshAll } from "$app/navigation";
  import Button from "../ui/Button.svelte";
  let {
    profileId,
    count,
    onretry = refreshAll,
    onmissing = refreshAll,
  }: {
    profileId: string;
    count: number | null;
    onretry?: () => void;
    onmissing?: () => void;
  } = $props();
  let open = $state(false);
  let unavailable = $state(false);
  function missing() {
    open = false;
    unavailable = true;
    onmissing();
  }
</script>

{#if count === null || unavailable}
  <div class="flex flex-wrap items-center gap-2">
    <p role="alert" class="m-0 text-sm text-danger">大会の優勝歴を取得できませんでした。</p>
    <Button
      label="大会の優勝歴を再試行"
      appearance="secondary"
      size="compact"
      onclick={() => {
        unavailable = false;
        onretry();
      }}
    >
      再試行
    </Button>
  </div>
{:else if count}
  <Button
    appearance="secondary"
    size="compact"
    class="min-h-11! self-start"
    label="大会優勝 {count}回"
    hasPopup
    onclick={() => (open = true)}
  >
    <span aria-hidden="true">🏆</span> 大会優勝{count > 1 ? " ×" + count : ""}
  </Button>
  {#if open}
    {#await import("./WinHistory.svelte") then dialog}<dialog.default
        {profileId}
        onclose={() => (open = false)}
        onmissing={missing}
      />{/await}
  {/if}
{/if}
