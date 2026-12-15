<script lang="ts">
  import type { GameId, MatchSummary } from "@tetraboard/protocol";
  import Button from "../ui/Button.svelte";
  import SectionHeading from "../ui/SectionHeading.svelte";
  import Icon from "../ui/Icon.svelte";
  import SkeletonCard from "../ui/SkeletonCard.svelte";
  import HorizontalScrollButtons from "../ui/HorizontalScrollButtons.svelte";

  let {
    game,
    preview: Preview,
  }: {
    game: GameId | "all";
    preview?: typeof import("./GameRecentMatches.svelte").default;
  } = $props();
  let matches = $state.raw<MatchSummary[]>([]);
  let list = $state<HTMLUListElement>()!;
  let humanOnly = $state(false);
  let loading = $state(true);
  let initial = $state(true);
  let error = $state(false);
  let pending = $state<"refresh" | "retry">();
  let now = $state(Date.now());
  let MatchHistoryCard = $state<typeof import("./MatchHistoryCard.svelte").default>();
  let request: AbortController | undefined;
  let clock: ReturnType<typeof setInterval>;

  async function refresh(source?: "refresh" | "retry") {
    request?.abort();
    const controller = new AbortController();
    request = controller;
    loading = true;
    pending = source;
    if (source !== "retry") error = false;
    try {
      const { fetchRecentMatches } = await import("./recentMatchesApi.ts");
      controller.signal.throwIfAborted();
      const result = await fetchRecentMatches(game, controller.signal, humanOnly);
      if (controller.signal.aborted) return;
      if (result.length) MatchHistoryCard ??= (await import("./MatchHistoryCard.svelte")).default;
      if (controller.signal.aborted) return;
      matches = result;
      if (list) list.scrollLeft = 0;
      error = false;
      now = Date.now();
      clearInterval(clock);
      clock = setInterval(() => (now = Date.now()), 60_000);
    } catch {
      if (!controller.signal.aborted) error = true;
    } finally {
      if (request === controller) {
        initial = loading = false;
        pending = request = undefined;
      }
    }
  }
  $effect(() => {
    const filter = { game, humanOnly };
    matches = [];
    error = false;
    loading = true;
    pending = undefined;
    const timer = setTimeout(() => {
      if (filter.game === game && filter.humanOnly === humanOnly) void refresh();
    }, 0);
    return () => {
      clearTimeout(timer);
      clearInterval(clock);
      request?.abort();
      request = undefined;
    };
  });
</script>

{#snippet status(hide = initial)}
  {#if loading && !pending}
    <p role="status" class={hide ? "sr-only" : "text-sm text-muted"}>
      最近の対局を読み込んでいます…
    </p>
  {:else if !loading && !error && !matches.length}
    <p class="text-sm text-muted">
      {humanOnly ? "対人戦の対局履歴がありません。" : "まだ対局履歴がありません。"}
    </p>
  {/if}
  {#if error}
    <div class="flex flex-col items-start gap-2">
      <p role="alert" class="text-sm text-danger">最近の対局を取得できませんでした。</p>
      <Button
        appearance="secondary"
        size="compact"
        disabled={loading}
        pending={pending === "retry"}
        onclick={() => refresh("retry")}
      >
        再試行
      </Button>
    </div>
  {/if}
{/snippet}
{#if game === "all" || !Preview}
  <section
    aria-labelledby="recent-matches-title"
    class="min-w-0 [@media(max-width:767px)]:order-first"
  >
    <SectionHeading
      id="recent-matches-title"
      title="最近行われた対局"
      description="保存済みの棋譜から、対局を振り返れます。"
    >
      <Button
        size="compact"
        appearance="quiet"
        disabled={loading}
        pending={pending === "refresh"}
        onclick={() => refresh("refresh")}
      >
        <Icon name="refresh" />更新
      </Button>
    </SectionHeading>
    <label class="mb-2 flex min-h-11 cursor-pointer items-center gap-2 text-sm">
      <input
        type="checkbox"
        bind:checked={humanOnly}
        onchange={() => (initial = false)}
      />対人戦のみ
    </label>
    {#if initial}
      <div class="flex gap-3 overflow-hidden pb-1">
        <SkeletonCard class="h-40 shrink-0 [width:min(360px,100%)]" />
        <SkeletonCard class="h-40 shrink-0 [width:min(360px,100%)]" />
      </div>
    {/if}
    <div class="relative isolate min-w-0">
      <!-- svelte-ignore a11y_no_noninteractive_tabindex (一覧をキーボードでスクロールできるようにします。) -->
      <ul
        bind:this={list}
        aria-label="最近行われた対局の棋譜"
        tabindex={matches.length ? 0 : undefined}
        class="m-0 flex w-full min-w-0 flex-nowrap gap-3 overflow-x-auto list-none p-0 pb-1"
      >
        {#if MatchHistoryCard}
          {#each matches as match (match.id)}
            <li class="min-w-0 shrink-0 [width:min(360px,100%)]">
              <MatchHistoryCard
                {match}
                to={`/matches/${match.id}`}
                class="h-full"
                relativeToMs={now}
                showGame={game === "all"}
              />
            </li>
          {/each}
        {/if}
      </ul>
      <HorizontalScrollButtons {list} label="最近の対局" content={matches} />
    </div>
    {@render status()}
  </section>
{:else}
  <Preview
    {game}
    {matches}
    {now}
    {initial}
    {loading}
    refreshing={pending === "refresh"}
    bind:humanOnly
    refresh={() => refresh("refresh")}
    {status}
    {MatchHistoryCard}
  />
{/if}
