<script lang="ts">
  import { gameCatalog } from "@tetraboard/protocol/games";
  import type { RatedMatchmakingGame } from "@tetraboard/protocol";
  import type { LobbyGameRatings } from "@tetraboard/protocol/general-lobby";
  import { followWithState } from "#lib/client/linkState.ts";
  import Icon from "../ui/Icon.svelte";
  import LobbyBoardPreview from "./LobbyBoardPreview.svelte";
  import { displayOrder } from "./order.ts";

  let {
    create = false,
    ratings,
    placements,
  }: {
    create?: boolean;
    ratings?: {
      games?: LobbyGameRatings["games"];
      registered: boolean;
      loading: boolean;
      error: boolean;
    };
    placements?: Record<string, number>;
  } = $props();
</script>

<div
  class={[
    "grid grid-cols-3 gap-3",
    !create && "[@media(max-width:767px)]:grid-cols-2 [@media(max-width:767px)]:gap-2",
  ]}
>
  {#each displayOrder as game}
    {@const path = gameCatalog[game].lobbyPath}
    <a
      href={path}
      onclick={create ? (e) => followWithState(e, path, { roomEntryIntent: "create" }) : undefined}
      class={[
        "flex min-w-0 items-center rounded-[18px] border border-solid border-line bg-white text-sm font-bold text-ink no-underline transition-colors hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-primary",
        create
          ? "flex-col gap-4 px-2 py-5 text-center"
          : "min-h-16 gap-4 px-4 py-3 leading-tight [@media(max-width:767px)]:gap-2 [@media(max-width:767px)]:rounded-xl [@media(max-width:767px)]:px-2 [@media(max-width:767px)]:py-2 [@media(max-width:767px)]:text-xs",
      ]}
    >
      {#if create}
        <div class="flex h-[70px] items-center justify-center">
          <LobbyBoardPreview {game} compact />
        </div>
      {:else}
        <LobbyBoardPreview {game} compact class="[@media(max-width:767px)]:w-8" />
      {/if}
      <div
        class={create
          ? "flex flex-col items-center"
          : "flex min-w-0 flex-1 flex-col items-start gap-1 wrap-anywhere"}
      >
        <span
          >{gameCatalog[game].name}{#if game === "four-reversi" || game === "reversi"}<span
              class="block text-xs">（オセロ）</span
            >{/if}</span
        >
        {#if !create && ratings && placements?.[game]}
          {@const details = ratings.games?.[game as RatedMatchmakingGame]}
          {@const summary = details?.summary}
          {@const enabled = details?.enabled}
          {#if ratings.error}
            <span class="text-xs font-normal text-muted">取得できませんでした</span>
          {:else if ratings.loading && !ratings.games}
            <span aria-hidden="true" class="h-4 w-20 max-w-full rounded bg-surface-muted"></span>
          {:else if ratings.registered}
            {#if !summary || summary.status === "error"}
              <span class="text-xs font-normal text-muted">取得できませんでした</span>
            {:else if summary.status === "rated"}
              <span class="flex min-w-0 items-center gap-1 text-sm font-bold tabular-nums">
                <Icon name="trophy" class="size-4" /><span class="sr-only">現在のレート </span>
                <span class="min-w-0">{summary.rating}</span>
              </span>
            {:else}
              <span class="text-xs font-normal text-muted tabular-nums"
                >{summary.games === 0 ? "認定前" : "認定中"}
                {summary.games}/{placements[game]}局</span
              >
            {/if}
          {/if}
          <span class="flex flex-col items-start gap-0.5 text-[11px] leading-tight text-muted">
            <span
              class={[
                "rounded-full px-2 py-0.5",
                enabled ? "bg-brand/10 text-brand" : "bg-surface-muted",
              ]}>レート戦</span
            >
            {#if !enabled}<span class="font-normal"
                >{enabled === false
                  ? "受付停止中"
                  : ratings.error
                    ? "受付状況不明"
                    : "受付確認中"}</span
              >{/if}
          </span>
        {/if}
      </div>
    </a>
  {/each}
</div>
