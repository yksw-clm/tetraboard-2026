<script module lang="ts">
  export { watchTournamentList } from "./tournamentList.ts";
</script>

<script lang="ts">
  import { gameCatalog } from "@tetraboard/protocol/games";
  import { appThemeClasses, gameThemes } from "#lib/appTheme.ts";
  import Avatar from "../ui/Avatar.svelte";
  import LobbyBoardPreview from "../lobby/LobbyBoardPreview.svelte";
  import { tournamentListDate } from "./tournamentPresentation.ts";
  import { freshTournamentWinners, type TimedTournament } from "./tournamentList.ts";

  let {
    tournament: t,
    mobile,
  }: {
    tournament: TimedTournament;
    mobile: boolean;
  } = $props();
</script>

<article
  aria-labelledby={`tournament-list-${t.id}-name`}
  class={[
    appThemeClasses[gameThemes[t.game]],
    "card card--default rounded-panel border border-solid border-line bg-white text-ink shadow-panel h-full min-w-0 gap-3 p-4 [@media(max-width:767px)]:px-3",
  ]}
>
  <div class="flex min-w-0 items-start gap-3">
    <div class="flex size-12 shrink-0 items-center justify-center rounded-control bg-surface-muted">
      <LobbyBoardPreview game={t.game} compact class="w-10! rotate-0! shadow-none!" />
    </div>
    <div class="min-w-0 flex-1">
      <p class="mb-1 text-xs font-semibold text-brand">{gameCatalog[t.game].name}</p>
      <h3 id={`tournament-list-${t.id}-name`} class="min-w-0 text-base font-bold wrap-anywhere">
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
        {#if mobile && t.status === "upcoming"}<span>
            受付中 ·
          </span>{/if}{#if t.status === "active"}<span>開催中 · </span>{/if}
        {#if t.status === "settling"}<span>結果集計中 · </span>{/if}
        <span>エントリー </span><strong class="text-base font-bold text-ink tabular-nums">
          {t.entryCount}人
        </strong>
      </p>
    {:else}
      {@const current = freshTournamentWinners(t)}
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
                <span class="min-w-0 text-sm font-semibold wrap-anywhere">
                  {winner.name}
                </span>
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
