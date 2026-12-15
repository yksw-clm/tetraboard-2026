<script lang="ts">
  import { ratedMatchmakingRules, type RatedMatchmakingGame } from "@tetraboard/protocol";
  import { readRatingSummary } from "#lib/client/matchmaking/matchmakingApi.ts";
  import Button from "../ui/Button.svelte";
  let { game }: { game: RatedMatchmakingGame } = $props();
  let attempt = $state(0);
  let result = $state.raw<Awaited<ReturnType<typeof readRatingSummary>> | "error" | null>(null);
  $effect(() => {
    void attempt;
    const controller = new AbortController();
    void readRatingSummary(game, controller.signal).then(
      (summary) => {
        if (!controller.signal.aborted) result = summary;
      },
      () => {
        if (!controller.signal.aborted) result = "error";
      },
    );
    return () => controller.abort();
  });
</script>

{#if result === null}
  <p role="status">レートを読み込んでいます…</p>
{:else if result === "error"}
  <div class="flex flex-col gap-2 items-center">
    <p role="alert">レートを取得できませんでした。</p>
    <Button
      appearance="secondary"
      size="compact"
      onclick={() => {
        result = null;
        attempt++;
      }}
    >
      レートを再取得する
    </Button>
  </div>
{:else}
  <div class="text-center">
    <p class="text-sm text-muted">現在のレート</p>
    <p class="mt-1 text-4xl font-bold tabular-nums">
      {result.status === "rated" ? Math.round(result.rating) : "認定中"}
    </p>
    {#if result.status === "placement"}<p class="mt-1 text-sm tabular-nums">
        {result.games} / {ratedMatchmakingRules[game].placementGames}局
      </p>{/if}
  </div>
{/if}
