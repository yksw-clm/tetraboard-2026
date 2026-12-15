<script lang="ts">
  import type { GameId } from "@tetraboard/protocol/games";
  import type { Participant, ResultGroup } from "./gameResult.ts";
  import Button from "../ui/Button.svelte";
  import PlayerAvatar from "../players/PlayerAvatar.svelte";
  import StoneCount from "./StoneCount.svelte";
  import PlayerRankBadge from "./PlayerRankBadge.svelte";
  import Stone from "#lib/board/reversi/Stone.svelte";
  let {
    game,
    groups,
    settings,
    reason,
    detail,
    knockoutStatus,
  }: {
    knockoutStatus?: { loading: boolean; error: string | null; retry(): void };
    game: GameId;
    groups: ResultGroup[];
    settings?: string;
    reason?: string;
    detail?: string;
  } = $props();
  const list = $derived(game === "four-reversi" || game === "four-shogi");
</script>

{#snippet participant(player: Participant)}
  <span class="inline-flex min-w-0 items-center gap-2" data-player-id={player.id}>
    <PlayerAvatar
      appearance={player.appearance}
      target={player.target}
      class={list || game === "shogi" ? "size-8" : "size-7"}
    />
    <span class="min-w-0 text-sm font-bold wrap-anywhere">{player.name}</span>
  </span>
{/snippet}
<section aria-label="対局結果の詳細" class="flex flex-col gap-3">
  {#if settings}<p class="text-xs text-muted">{settings}</p>{/if}
  {#if reason}<p class={game === "shogi" ? "font-bold text-brand" : "text-[13px] text-muted"}>
      {reason}
    </p>{/if}
  {#if detail}<p class="text-[13px] text-muted">{detail}</p>{/if}
  {#each groups as group}
    <section aria-label={group.heading}>
      {#if group.heading}<h3 class="m-0 text-sm font-bold">{group.heading}</h3>{/if}
      {#if game === "four-shogi"}<div
          class="grid grid-cols-[3fr_2fr] gap-3 mt-3 text-xs font-bold text-muted"
        >
          <span></span>撃破
        </div>{/if}
      <ul class="m-0 list-none p-0 flex flex-col" class:gap-3={!list}>
        {#each group.rows as row}
          <li
            aria-label={row.player.name + "の結果"}
            class={[
              list ? "border-b border-solid border-line py-3" : "",
              row.targets ? "grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-3" : "flex gap-2",
              "items-center",
              game === "shogi" && "rounded-lg bg-surface-muted p-3",
            ]}
          >
            <div class="flex min-w-0 flex-1 items-center gap-2">
              {#if list}
                {#if row.rank}<PlayerRankBadge rank={row.rank} />{/if}
                {#if row.color}
                  <span class="inline-flex w-14 items-center gap-2">
                    <StoneCount color={row.color} count={row.count ?? null} />
                    {#if row.count === null}<span class="text-xs text-muted">脱落</span>{/if}
                  </span>
                {:else}<span class="text-brand text-xs font-bold">{row.side}</span>{/if}
              {:else if row.color}
                <strong class="w-16 shrink-0 text-sm">{row.label}</strong>
                <Stone color={row.color} className="size-5 shrink-0" />
                {#if row.count != null}<span class="min-w-8 text-sm tabular-nums">
                    {row.count}{game === "gomoku" ? "個" : ""}
                  </span>{/if}
              {/if}
              {@render participant(row.player)}
              {#if game === "shogi"}<span class="ml-auto shrink-0">{row.label}</span>{/if}
              {#if row.detail}<span class="text-xs text-muted">{row.detail}</span>{/if}
            </div>
            {#if row.targets}
              <div aria-label="撃破したプレイヤー" class="flex flex-col gap-2 min-w-0 text-xs">
                {#if knockoutStatus?.error}
                  <span role="alert">撃破情報を取得できませんでした。</span>
                  <Button size="compact" appearance="secondary" onclick={knockoutStatus.retry}>再試行</Button>
                {:else if knockoutStatus?.loading}
                  <span role="status">読み込み中…</span>
                {:else}
                  {#each row.targets as target}{@render participant(target)}{:else}なし{/each}
                {/if}
              </div>
            {/if}
          </li>
        {/each}
      </ul>
    </section>
  {/each}
</section>
