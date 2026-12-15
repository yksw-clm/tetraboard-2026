<script lang="ts">
  import { gameCatalog, type GameId } from "@tetraboard/protocol/games";
  import { appThemeClasses, gameThemes } from "#lib/appTheme.ts";
  import Avatar from "../ui/Avatar.svelte";
  import Button from "../ui/Button.svelte";
  import HorizontalScrollButtons from "../ui/HorizontalScrollButtons.svelte";
  import SkeletonCard from "../ui/SkeletonCard.svelte";
  import LobbyBoardPreview from "../lobby/LobbyBoardPreview.svelte";
  import { tournamentListDate } from "./tournamentPresentation.ts";
  import type { emptyPage, watchTournamentList, freshTournamentWinners } from "./tournamentList.ts";

  let { game, headingLevel = "h2" }: { game: GameId | "all"; headingLevel?: "h1" | "h2" } =
    $props();
  let list = $state<HTMLUListElement>()!;
  let result = $state.raw<ReturnType<typeof emptyPage>>();
  let actions: ReturnType<typeof watchTournamentList> | undefined;
  let fresh = $state<typeof freshTournamentWinners>()!;
  const tournaments = $derived(result?.tournaments ?? []);
  const titleId = $derived(`tournament-list-${game}-title`);
  $effect(() => {
    const scope = game;
    let alive = true;
    result = undefined;
    void import("./tournamentList.ts").then((api) => {
      if (!alive) return;
      fresh = api.freshTournamentWinners;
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
  <svelte:element this={headingLevel} id={titleId} class="mb-4 text-xl font-bold"
    >大会一覧</svelte:element
  >
  {#if result?.error}
    <p role="alert" class="mb-3 text-sm text-danger">
      {result.error}
      <Button
        appearance="quiet"
        size="compact"
        disabled={result.pending !== null}
        onclick={() => actions?.refresh()}>再試行</Button
      >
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
  {:else if result?.loaded && !tournaments.length}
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
          <article
            aria-labelledby={`tournament-list-${t.id}-name`}
            class={[
              appThemeClasses[gameThemes[t.game]],
              "card card--default rounded-panel border border-solid border-line bg-white text-ink shadow-panel h-full min-w-0 gap-3 p-4 [@media(max-width:767px)]:px-3",
            ]}
          >
            <div class="flex min-w-0 items-start gap-3">
              <div
                class="flex size-12 shrink-0 items-center justify-center rounded-control bg-surface-muted"
              >
                <LobbyBoardPreview game={t.game} compact class="w-10! rotate-0! shadow-none!" />
              </div>
              <div class="min-w-0 flex-1">
                <p class="mb-1 text-xs font-semibold text-brand">{gameCatalog[t.game].name}</p>
                <h3
                  id={`tournament-list-${t.id}-name`}
                  class="min-w-0 text-base font-bold wrap-anywhere"
                >
                  {t.name}
                </h3>
              </div>
            </div>
            <p class="text-xs text-muted tabular-nums">
              {tournamentListDate(t.startsAtMs, t.endsAtMs)}
            </p>
            <div class="mt-auto flex flex-wrap items-center justify-between gap-3">
              {#if t.status !== "finished"}
                <p class="flex flex-wrap items-baseline gap-x-1 text-xs text-muted">
                  {#if t.status === "active"}<span>開催中 · </span>{/if}
                  {#if t.status === "settling"}<span>結果集計中 · </span>{/if}
                  <span>エントリー </span><strong class="text-base font-bold text-ink tabular-nums"
                    >{t.entryCount}人</strong
                  >
                </p>
              {:else}
                {@const current = fresh(t)}
                {@const winners = current ?? t.winners}
                <div class="flex min-w-0 flex-1 items-center gap-2">
                  {#if winners.length}
                    <p class="shrink-0 text-xs font-bold text-muted">
                      {winners.length > 1 ? "同率優勝" : "優勝"}
                    </p>
                    <ul class="m-0 flex min-w-0 list-none flex-wrap gap-x-4 gap-y-2 p-0">
                      {#each winners as winner}
                        <li class="flex min-w-0 items-center gap-2">
                          <Avatar
                            src={winner.avatarUrl}
                            frame={current ? winner.avatarFrame : undefined}
                            class="size-7"
                          />
                          <span class="min-w-0 text-sm font-semibold wrap-anywhere"
                            >{winner.name}</span
                          >
                        </li>
                      {/each}
                    </ul>
                  {:else}<p class="text-sm text-muted">表彰なし</p>{/if}
                </div>
              {/if}
              <a
                href={`/tournaments/${t.id}`}
                class="ml-auto inline-flex min-h-11 shrink-0 items-center text-sm font-bold text-brand underline"
              >
                {t.status === "finished" ? "結果を見る" : "詳細へ"}
              </a>
            </div>
          </article>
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
      onclick={() => actions?.more()}>もっと見る</Button
    >
  {/if}
</section>
