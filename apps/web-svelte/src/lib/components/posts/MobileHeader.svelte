<script lang="ts">
  import { onMount } from "svelte";
  import { gameCatalog, type GameId } from "@tetraboard/protocol/games";
  import { dailyPuzzleResponseSchema } from "@tetraboard/protocol/daily-puzzles";
  import { tournamentDate } from "@tetraboard/protocol/tournament-pages";
  import { followWithState } from "../../client/linkState.ts";
  import { tournamentClock } from "../../client/tournamentClock.ts";
  import { mobileLobby } from "../tournaments/mobileLobby.ts";
  import type { LobbyGame } from "../../../params/lobbyGame.ts";
  import Button from "../ui/Button.svelte";
  import Icon from "../ui/Icon.svelte";
  import LobbyBoardPreview from "../lobby/LobbyBoardPreview.svelte";
  let { game, save }: { game: LobbyGame; save: () => void } = $props();
  let rules = $state(false);
  let today = $state(false);
  const shared = $derived(
    $tournamentClock
      ? mobileLobby(game, $tournamentClock.sections, $tournamentClock.now)
      : undefined,
  );
  const next = $derived(shared?.upcoming[0]);
  const status = $derived(shared?.active.length ? "開催中" : next ? "受付中" : null);
  const descriptions = {
    "four-gomoku": "4色でつなぐ五連。ひとりでも、チームでも。",
    gomoku: "五つの石をつなぐ、黒と白の真剣勝負。",
    reversi: "黒と白で楽しむリバーシ。",
    shogi: "先手と後手で楽しむ将棋。",
    "four-reversi": "4色で楽しむリバーシ。",
    "four-shogi": "4方向から楽しむ将棋。",
  } satisfies Record<GameId, string>;

  const tabs = [
    ["play", "対局"],
    ["rankings", "ランキング"],
    ["posts", "投稿"],
    ["tournaments", "大会"],
  ] as const;

  function tabPath(id: string) {
    const path = gameCatalog[game].lobbyPath;
    return id === "posts" ? path + "/posts" : id === "play" ? path : path + "?lobbyTab=" + id;
  }
  function select(e: MouseEvent, id: string) {
    if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (id === "posts") e.preventDefault();
    else followWithState(e, tabPath(id), { scrollToTop: true, lobbyTabNavigation: true });
  }
  onMount(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    void fetch("/api/daily-puzzles/today", { signal })
      .then(async (r) => {
        if (r.ok) today = dailyPuzzleResponseSchema.safeParse(await r.json()).success;
      })
      .catch(() => {});

    return () => controller.abort();
  });
</script>

{#snippet title()}
  <div class="flex min-w-0 items-center gap-5 [@media(max-width:767px)]:gap-2.5">
    <span class="grid size-16 shrink-0 place-items-center [@media(max-width:767px)]:size-10">
      <LobbyBoardPreview {game} compact class="w-12! [@media(max-width:767px)]:w-9!" />
    </span>
    <div
      class="min-w-0 [@media(max-width:767px)]:grid [@media(max-width:767px)]:grid-cols-[auto_1fr] [@media(max-width:767px)]:items-center [@media(max-width:767px)]:gap-x-2"
    >
      <h1
        class="text-[36px] leading-[1.35] tracking-[0.02em] [@media(max-width:767px)]:text-[22px]"
      >
        {gameCatalog[game].name}
      </h1>
      <p
        class="mt-[6px]! text-sm text-muted [@media(max-width:767px)]:col-span-2 [@media(max-width:767px)]:row-start-2 [@media(max-width:767px)]:mt-0! [@media(max-width:767px)]:text-xs"
      >
        ひとりでも、友達とでも。{descriptions[game]}
      </p>
      <div class="flex flex-wrap items-center [@media(max-width:767px)]:justify-self-start">
        <Button
          appearance="quiet"
          class="-ml-[9px] px-[9px]! text-[13px]! [@media(max-width:767px)]:ml-0 [@media(max-width:767px)]:min-h-11! [@media(max-width:767px)]:px-1.5!"
          onclick={() => (rules = true)}
        >
          <Icon name="book" />遊び方
        </Button>
        {#if today}<Button
            appearance="quiet"
            href="/daily?game={game}"
            class="px-[9px]! text-[13px]! [@media(max-width:767px)]:min-h-11! [@media(max-width:767px)]:px-1.5!"
          >
            <Icon name="board" />今日のパズル
          </Button>{/if}
      </div>
    </div>
  </div>
{/snippet}
{@render title()}
{#if next}
  {@const detail = "/tournaments/" + next.id}
  <section
    aria-label="次回の大会案内"
    class="flex min-w-0 items-center gap-2 rounded-control border border-line bg-white px-2.5 py-1.5"
  >
    <div class="min-w-0 flex-1 wrap-anywhere">
      <p class="text-sm font-bold">
        <span
          class="mr-1.5 inline-block rounded-full bg-surface-muted px-1.5 py-0.5 align-middle text-[11px] leading-tight whitespace-nowrap text-brand"
        >
          受付中
        </span>{next.name}
      </p>
      <p class="text-xs text-muted">
        {tournamentDate(next.startsAtMs, next.endsAtMs, { showTimeZone: false })}
      </p>
    </div>
    <Button
      href={detail}
      onclick={(e) => {
        if (!e.button && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) save();
        followWithState(e, detail, { tournamentEntrySource: "lobby" });
      }}
      size="compact"
      class="min-h-11! px-2.5!"
    >
      大会詳細
    </Button>
  </section>
{/if}
<nav
  aria-label="ゲームロビー"
  class="sticky top-0 z-10 grid grid-cols-4 rounded-b-control border-b border-solid border-line bg-white shadow-sm"
>
  {#each tabs as [id, label]}
    <a
      href={tabPath(id)}
      aria-current={id === "posts" ? "page" : undefined}
      onclick={(e) => select(e, id)}
      class="relative flex min-h-12 min-w-0 flex-col items-center justify-center whitespace-nowrap px-0.5 text-[13px] leading-tight font-bold text-muted no-underline outline-offset-[-3px] focus-visible:outline-2 focus-visible:outline-focus aria-[current=page]:text-brand aria-[current=page]:after:absolute aria-[current=page]:after:inset-x-2 aria-[current=page]:after:bottom-0 aria-[current=page]:after:h-[3px] aria-[current=page]:after:rounded-full aria-[current=page]:after:bg-brand"
    >
      {label}{#if id === "tournaments" && status}<span class="text-[10px] leading-tight text-brand">
          {status}
        </span>{/if}
    </a>
  {/each}
</nav>
{#if rules}
  {#await import("../lobby/HowToPlayDialog.svelte") then dialog}
    <dialog.default {game} onclose={() => (rules = false)} />
  {/await}
{/if}
