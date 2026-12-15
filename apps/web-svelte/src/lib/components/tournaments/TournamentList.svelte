<script lang="ts">
  import type { GameId } from "@tetraboard/protocol/games";
  import Button from "../ui/Button.svelte";
  import HorizontalScrollButtons from "../ui/HorizontalScrollButtons.svelte";
  import SkeletonCard from "../ui/SkeletonCard.svelte";
  import type { emptyPage, watchTournamentList } from "./tournamentList.ts";

  import type { MobileLobby } from "./mobileLobby.ts";
  let {
    game,
    lobby,
    mobile = false,
    headingLevel = "h2",
  }: {
    game: GameId | "all";
    mobile?: boolean;
    lobby?: MobileLobby;
    headingLevel?: "h1" | "h2";
  } = $props();
  let list = $state<HTMLUListElement>()!;
  let result = $state.raw<ReturnType<typeof emptyPage>>();
  let actions: ReturnType<typeof watchTournamentList> | undefined;
  let TournamentCard = $state<typeof import("./TournamentCard.svelte").default>()!;
  const tournaments = $derived(
    lobby && result ? lobby.list(result.tournaments) : (result?.tournaments ?? []),
  );
  const titleId = $derived(`tournament-list-${game}-title`);
  $effect(() => {
    const scope = game;
    let alive = true;
    result = undefined;
    void import("./TournamentCard.svelte").then((api) => {
      if (!alive) return;
      TournamentCard = api.default;
      actions = api.watchTournamentList(scope, (next) => (result = next));
    });
    return () => {
      alive = false;
      actions?.stop();
      actions = undefined;
    };
  });
</script>

<section aria-labelledby={titleId} class="min-w-0">
  <svelte:element this={headingLevel} id={titleId} class="mb-4 text-xl font-bold">
    {mobile && tournaments.every((t) => t.status !== "upcoming" && t.status !== "active")
      ? "大会結果"
      : "大会一覧"}
  </svelte:element>
  {#if result?.error}
    <p role="alert" class="mb-3 text-sm text-danger">
      {result.error}
      <Button
        appearance="quiet"
        size="compact"
        disabled={result.pending !== null}
        onclick={() => actions?.refresh()}
      >
        再試行
      </Button>
    </p>
  {/if}
  {#if !result?.loaded && !result?.error}
    <div class="flex gap-3 overflow-hidden [@media(min-width:768px)]:pb-1">
      <p role="status" class="sr-only">大会一覧を読み込んでいます…</p>
      <SkeletonCard class="h-34 w-full shrink-0 [@media(min-width:768px)]:w-[min(320px,100%)]" />
      <SkeletonCard
        class="hidden h-34 w-[min(320px,100%)] shrink-0 [@media(min-width:768px)]:flex"
      />
    </div>
  {:else if result?.loaded && !result.tournaments.length}
    <p class="rounded-control bg-white p-5 text-center text-sm text-muted">
      公開されている大会はありません。
    </p>
  {/if}
  <div class="relative isolate min-w-0">
    <!-- svelte-ignore a11y_no_noninteractive_tabindex (一覧をキーボードでスクロールできるようにします。) -->
    <ul
      bind:this={list}
      aria-label="大会一覧の大会"
      tabindex={tournaments.length ? 0 : undefined}
      class="m-0 flex w-full min-w-0 list-none flex-col gap-3 p-0 [@media(min-width:768px)]:flex-row [@media(min-width:768px)]:flex-nowrap [@media(min-width:768px)]:overflow-x-auto [@media(min-width:768px)]:pb-1"
    >
      {#each tournaments as t (t.id)}
        <li
          class="min-w-0 [@media(min-width:768px)]:shrink-0 [@media(min-width:768px)]:[width:min(320px,100%)]"
        >
          <TournamentCard tournament={t} {mobile} />
        </li>
      {/each}
    </ul>
    <div class="hidden [@media(min-width:768px)]:block">
      <HorizontalScrollButtons {list} label="大会一覧" content={tournaments} />
    </div>
  </div>
  {#if result?.nextCursor}
    <Button
      appearance="secondary"
      class="mt-3 w-full"
      disabled={result.pending !== null}
      pending={result.pending === "more"}
      onclick={() => actions?.more()}
    >
      もっと見る
    </Button>
  {/if}
</section>
