<script lang="ts">
  import { untrack } from "svelte";
  import {
    badgeDefinitions,
    getBadgeProgress,
    type RoomMode,
    type GameId,
  } from "@tetraboard/protocol";
  import { gameCatalog } from "@tetraboard/protocol/games";
  import { statsScopeLabel } from "../players/statsPresentation.ts";
  import BadgeImage from "../../notifications/BadgeImage.svelte";
  import type { Records } from "./records.svelte.ts";
  import Card from "../ui/Card.svelte";
  import Button from "../ui/Button.svelte";
  import StatsTable from "./StatsTable.svelte";
  let {
    records,
    game,
    mode,
    onrefresh,
  }: { records: Records; game: GameId; mode: RoomMode; onrefresh: () => void } = $props();
  const stats = $derived(records.statsFor(game));
  const formations = $derived(
    game === "four-shogi" && mode === "singles" ? records.formations : null,
  );
  const progress = $derived(
    stats.data && gameCatalog[game].hasModes && mode === "singles"
      ? getBadgeProgress(game, stats.data)
      : [],
  );
  $effect(() => {
    const current = stats;
    untrack(() => void current.load());
  });
  $effect(() => {
    const current = formations;
    untrack(() => void current?.load());
  });
</script>

<Card wrapContent={false}>
  {#if progress.length}
    <section aria-labelledby="account-badges-title" class="flex min-w-0 flex-col gap-2">
      <h2 id="account-badges-title" class="m-0 text-lg font-bold">バッジ</h2>
      <p class="m-0 text-xs text-muted">シングルス・{statsScopeLabel(game, "singles")}</p>
      <ul class="m-0 grid list-none grid-cols-2 gap-2 p-0">
        {#each progress as b}
          {@const definition = badgeDefinitions[b.id]}
          <li
            class="flex min-w-0 flex-col items-center gap-2 rounded-panel bg-surface-muted p-2 text-center [@media(min-width:651px)]:flex-row [@media(min-width:651px)]:text-left"
          >
            <BadgeImage {game} {b} size={72} />
            <div class="flex min-w-0 flex-1 flex-col gap-0.5">
              <div
                class="flex flex-wrap items-baseline justify-center gap-x-2 [@media(min-width:651px)]:justify-start"
              >
                <h3 class="m-0 text-sm font-bold">{definition.name}</h3>
                <span class="text-xs text-muted">{b.tier === 0 ? "未獲得" : "星" + b.tier}</span>
              </div>
              <p class="m-0 text-xs tabular-nums wrap-anywhere">
                {b.value}{definition.unit}{b.nextThreshold !== null
                  ? " / " + b.nextThreshold + definition.unit
                  : ""}
              </p>
              <p class="m-0 text-[11px] leading-snug text-muted">{definition.condition}</p>
            </div>
          </li>
        {/each}
      </ul>
    </section>
  {/if}
  <section
    aria-labelledby="account-stats-title"
    class="min-w-0 flex flex-col gap-3 not-first:mt-2 not-first:border-0 not-first:border-t not-first:border-solid not-first:border-line not-first:pt-5"
  >
    <div class="flex items-center justify-between gap-2">
      <h2 id="account-stats-title" class="text-lg font-bold">戦績</h2>
      <Button
        appearance="quiet"
        size="compact"
        disabled={!!stats.pending || !!formations?.pending}
        pending={stats.pending === "refresh" || formations?.pending === "refresh"}
        onclick={() => {
          void stats.load("refresh");
          void formations?.load("refresh");
          onrefresh();
        }}
      >
        更新
      </Button>
    </div>
    <p class="text-xs text-muted">{statsScopeLabel(game, mode)}</p>
    <div class="flex flex-col gap-3">
      {#if stats.data}
        <StatsTable stats={stats.data} {mode} />
        {#if formations}<p class="m-0 text-xs text-muted">
            撃破率は1局あたりの平均撃破人数です。
          </p>{/if}
      {:else if stats.pending === "initial"}<p role="status" class="text-sm text-muted">
          戦績を読み込んでいます…
        </p>{/if}
      {#if stats.error}
        <div class="flex flex-col items-start gap-2">
          <p role="alert" class="text-sm text-danger">戦績を取得できませんでした。</p>
          <Button
            size="compact"
            appearance="secondary"
            disabled={!!stats.pending}
            pending={stats.pending === "retry"}
            onclick={() => stats.load("retry")}
          >
            再試行
          </Button>
        </div>
      {/if}
    </div>
    {#if formations}
      {#await import("./FormationStats.svelte")}<p role="status" class="text-sm text-muted">
          戦法別戦績を読み込んでいます…
        </p>
      {:then view}<view.default resource={formations} />{/await}
    {/if}
  </section>
</Card>
