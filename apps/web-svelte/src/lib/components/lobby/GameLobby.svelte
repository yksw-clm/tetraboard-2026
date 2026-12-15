<script lang="ts">
  import { onMount, type Snippet } from "svelte";
  import { readRatedAvailability } from "#lib/client/matchmaking/matchmakingApi.ts";
  import SiteFooter from "../SiteFooter.svelte";
  import FeedbackEntry from "../feedback/FeedbackEntry.svelte";
  import { updatesLink } from "#lib/navigation.ts";
  import { tournamentClock } from "#lib/client/tournamentClock.ts";
  import { mobileLobby } from "../tournaments/mobileLobby.ts";
  import { tournamentDate } from "@tetraboard/protocol/tournament-pages";
  import { followWithState } from "#lib/client/linkState.ts";
  import type { TournamentLobbySections } from "@tetraboard/protocol";
  import { page } from "$app/state";
  import { goto } from "$app/navigation";
  import { gameCatalog } from "@tetraboard/protocol/games";
  import { isRatedMatchmakingGame, lobbyAnnouncementSchema } from "@tetraboard/protocol";
  import { dailyPuzzleResponseSchema } from "@tetraboard/protocol/daily-puzzles";
  import type { LobbyGame } from "../../../params/lobbyGame.ts";
  import type { LobbyRoomCard } from "@tetraboard/protocol/general-lobby";
  import { restoreRegistration } from "#lib/client/registrationRestore.ts";
  import type { Draft } from "#lib/client/roomEntry.ts";
  import { gameThemes } from "#lib/appTheme.ts";
  import { provideProfiles } from "../players/profiles.svelte.ts";
  import Button from "../ui/Button.svelte";
  import Icon from "../ui/Icon.svelte";
  import LobbyBoardPreview from "./LobbyBoardPreview.svelte";
  import GameLobbyRooms from "./GameLobbyRooms.svelte";
  import GameRecentMatches from "../matches/GameRecentMatches.svelte";
  import RecentMatches from "../matches/RecentMatches.svelte";
  import TournamentEntrance from "../tournaments/TournamentEntrance.svelte";
  import TournamentList from "../tournaments/TournamentList.svelte";
  import LobbyRankings from "./LobbyRankings.svelte";
  import LobbyPosts from "./LobbyPosts.svelte";

  let { game, children }: { game: LobbyGame; children?: Snippet } = $props();
  const descriptions = {
    "four-gomoku": "4色でつなぐ五連。ひとりでも、チームでも。",
    gomoku: "五つの石をつなぐ、黒と白の真剣勝負。",
    reversi: "黒と白で楽しむリバーシ。",
    shogi: "先手と後手で楽しむ将棋。",
    "four-reversi": "4色で楽しむリバーシ。",
    "four-shogi": "4方向から楽しむ将棋。",
  } satisfies Record<LobbyGame, string>;

  provideProfiles();
  let available = $state(false);
  const rated = $derived(game === "shogi" || game === "four-reversi" || available);
  const path = $derived(gameCatalog[game].lobbyPath);
  const media = window.matchMedia("(max-width: 767px)");
  let mobile = $state(media.matches);
  const tabs = [
    ["play", "対局"],
    ["rankings", "ランキング"],
    ["posts", "投稿"],
    ["tournaments", "大会"],
  ] as const;
  const tab = $derived.by(() => {
    const value = page.url.searchParams.get("lobbyTab");
    return value === "rankings" || value === "tournaments" ? value : "play";
  });
  const play = $derived(!mobile || tab === "play");
  const tournaments = $derived(!mobile || tab === "tournaments");
  let sections = $state.raw<TournamentLobbySections>();
  const shared = $derived(
    mobile && $tournamentClock
      ? mobileLobby(game, $tournamentClock.sections, $tournamentClock.now)
      : undefined,
  );
  const local = $derived(
    shared ?? (mobile && sections ? mobileLobby(game, sections, 0) : undefined),
  );
  const next = $derived(shared?.upcoming[0]);
  const status = $derived(shared?.active.length ? "開催中" : next ? "受付中" : null);
  let rankingsTarget: HTMLDivElement;
  let tournamentTarget = $state<HTMLDivElement>();
  $effect(() => {
    if (mobile) return;
    if (tab === "rankings") rankingsTarget.scrollIntoView();
    if (tab === "tournaments") tournamentTarget?.scrollIntoView();
  });
  function tabPath(id: string) {
    if (id === "posts") return path + "/posts";
    const url = new URL(page.url.href);
    url.searchParams.delete("lobbyTab");
    if (id !== "play") url.searchParams.set("lobbyTab", id);
    return path + url.search + url.hash;
  }
  function select(event: MouseEvent, id: string) {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      event.shiftKey ||
      id === "posts"
    )
      return;
    event.preventDefault();
    if (id === tab) return;
    const link = event.currentTarget as HTMLAnchorElement;
    void goto(tabPath(id), {
      state: { ...page.state, scrollToTop: true, lobbyTabNavigation: true },
    }).then(() => {
      if (document.activeElement === document.body) link.focus({ preventScroll: true });
    });
  }
  function matchmaking() {
    const url = new URL(page.url.href);
    url.searchParams.set("matchmaking", "1");
    void goto(url, { state: { matchmakingFromLobby: true } });
  }

  // 総合ロビーの goto が渡す状態を、その履歴項目で一度だけ受け取ります。
  const initial = page.state as Record<string, unknown>;
  const { roomEntryIntent, ...rest } = initial;
  let dialog = $state<"create" | "join" | "practice" | "rules" | undefined>(
    roomEntryIntent === "create" ? "create" : undefined,
  );
  let room = $state.raw<Pick<LobbyRoomCard, "id"> & { instanceId?: string }>();
  let draft = $state.raw<Draft>();
  onMount(() =>
    restoreRegistration((entry) => {
      draft = entry.draft;
      room = entry.selectedRoomId ? { id: entry.selectedRoomId } : undefined;
      dialog = entry.intent;
    }),
  );
  function open(intent: "create" | "join" | "practice", selected?: LobbyRoomCard) {
    room = selected;
    dialog = intent;
  }
  function close() {
    dialog = undefined;
  }
  let today = $state(false);
  let entry = $state<ReturnType<typeof lobbyAnnouncementSchema.parse>["announcement"]>();
  onMount(() => {
    if (roomEntryIntent === "create")
      void goto(page.url.href, { replace: true, shallow: true, state: rest });
    const sync = () => (mobile = media.matches);
    media.addEventListener("change", sync);
    const controller = new AbortController();
    const signal = controller.signal;
    if (game === "reversi" || game === "four-shogi") {
      void readRatedAvailability(game, signal)
        .then((enabled) => {
          if (!signal.aborted) available = enabled;
        })
        .catch(() => {});
    }
    if (game !== "four-reversi" && game !== "four-gomoku")
      void fetch("/api/daily-puzzles/today", { signal })
        .then(async (r) => {
          if (r.ok) today = dailyPuzzleResponseSchema.safeParse(await r.json()).success;
        })
        .catch(() => {});
    void fetch("/api/announcements/lobby?game=" + game, { cache: "no-store", signal })
      .then(async (r) => {
        if (r.ok) entry = lobbyAnnouncementSchema.parse(await r.json()).announcement;
      })
      .catch(() => {});
    return () => {
      controller.abort();
      media.removeEventListener("change", sync);
    };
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
          onclick={() => (dialog = "rules")}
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
<main
  class="mx-auto max-w-[1148px] px-6 [@media(max-width:650px)]:px-5 flex flex-col gap-[22px] pt-6 [@media(max-width:767px)]:gap-2.5 [@media(max-width:767px)]:pt-3"
>
  {#if mobile}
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
          onclick={(e) => followWithState(e, detail, { tournamentEntrySource: "lobby" })}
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
          aria-current={tab === id ? "page" : undefined}
          onclick={(e) => select(e, id)}
          class="relative flex min-h-12 min-w-0 flex-col items-center justify-center whitespace-nowrap px-0.5 text-[13px] leading-tight font-bold text-muted no-underline outline-offset-[-3px] focus-visible:outline-2 focus-visible:outline-focus aria-[current=page]:text-brand aria-[current=page]:after:absolute aria-[current=page]:after:inset-x-2 aria-[current=page]:after:bottom-0 aria-[current=page]:after:h-[3px] aria-[current=page]:after:rounded-full aria-[current=page]:after:bg-brand"
        >
          {label}{#if id === "tournaments" && status}<span
              class="text-[10px] leading-tight text-brand"
            >
              {status}
            </span>{/if}
        </a>
      {/each}
    </nav>
  {/if}
  <div
    class="flex flex-col gap-[22px] [@media(max-width:650px)]:gap-[18px] [@media(min-width:768px)]:contents"
  >
    <div class="flex items-center justify-between gap-5 [@media(max-width:767px)]:contents">
      {#if !mobile}{@render title()}{/if}
      {#if play}
        <section
          aria-label="対局を始める"
          class={[
            "grid w-full max-w-[576px] grid-cols-2 gap-3 [@media(min-width:768px)]:w-[min(48%,28rem)] [@media(min-width:768px)]:shrink-0",
            !rated && "[@media(max-width:400px)]:grid-cols-1",
          ]}
        >
          <Button
            class="w-full min-w-0 min-h-12! gap-2! px-3! whitespace-normal!"
            hasPopup
            onclick={() => open("practice")}
          >
            <Icon name="robot" />CPUと遊ぶ
          </Button>
          <Button
            class="w-full min-w-0 min-h-12! gap-2! px-3! whitespace-normal!"
            appearance="secondary"
            onclick={() => open("create")}
          >
            <Icon name="plus" />公開ルームを作る
          </Button>
          {#if rated}<Button class="col-span-full w-full min-h-12!" onclick={matchmaking}>
              <Icon name="shuffle" />レート戦
            </Button>{/if}
        </section>
      {/if}
    </div>
    {#if entry}
      <section aria-label="ロビーのお知らせ" class="min-w-0 wrap-anywhere">
        <div
          class="card card--default rounded-panel border border-line bg-white shadow-panel py-[10px] px-[14px] [@media(max-width:767px)]:px-3 grid! grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0"
        >
          <h2 class="col-start-1 row-start-1 text-sm font-bold">{entry.title}</h2>
          <p
            class="col-span-2 row-start-2 text-xs leading-relaxed text-muted [@media(min-width:768px)]:col-span-1"
          >
            {entry.summary}
          </p>
          <a
            class="col-start-2 row-start-1 inline-flex min-h-11 items-center text-xs text-brand underline [@media(min-width:768px)]:row-end-3"
            href="/updates/{entry.id}"
          >
            お知らせへ<span class="sr-only">：{entry.title}</span>
          </a>
        </div>
      </section>
    {/if}
    <TournamentEntrance {game} show={tournaments} bind:data={sections} lobby={local} />
    <div
      class="grid grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] items-start gap-5 [@media(max-width:767px)]:grid-cols-1 [@media(max-width:767px)]:gap-[18px]"
    >
      <div
        hidden={!play}
        class="min-w-0 [@media(min-width:768px)]:row-span-2 [@media(min-width:768px)]:self-stretch"
      >
        <GameLobbyRooms {game} onJoin={(selected) => open("join", selected)} />
      </div>
      <div bind:this={rankingsTarget} hidden={mobile && tab !== "rankings"} class="min-w-0">
        <LobbyRankings {game} {mobile} />
      </div>
      {#if play}<RecentMatches {game} preview={GameRecentMatches} />{/if}
      <LobbyPosts
        {game}
        {mobile}
        blocked={!!dialog ||
          !!roomEntryIntent ||
          !!initial.registrationReturn ||
          !!initial.matchmakingRejoin}
      />
      {#if tournaments}<div
          bind:this={tournamentTarget}
          class="min-w-0 [@media(min-width:768px)]:col-span-2 [@media(min-width:768px)]:col-start-1 [@media(min-width:768px)]:row-start-4"
        >
          <TournamentList {game} {mobile} lobby={local} />
        </div>{/if}
    </div>
    {@render children?.()}
    <SiteFooter links={[updatesLink]}>
      <FeedbackEntry context={{ page: "lobby", game }} theme={gameThemes[game]} />
    </SiteFooter>
  </div>
</main>
{#if dialog === "join" || dialog === "create"}
  {#await import("./RoomEntryDialog.svelte")}<span role="status" class="sr-only">
      画面を読み込んでいます…
    </span>
  {:then entryDialog}
    <entryDialog.default
      {game}
      intent={dialog}
      selectedRoomId={room?.id}
      instanceId={room?.instanceId}
      theme={gameThemes[game]}
      initial={draft}
      onclose={(value) => {
        draft = value;
        close();
      }}
    />
  {/await}
{:else if dialog === "practice"}
  {#await import("./PracticeLevelDialog.svelte")}<span role="status" class="sr-only">
      画面を読み込んでいます…
    </span>{:then practice}<practice.default {game} onclose={close} />{/await}
{:else if dialog === "rules"}
  {#await import("./HowToPlayDialog.svelte")}<span role="status" class="sr-only">
      画面を読み込んでいます…
    </span>{:then rules}<rules.default {game} onclose={close} />{/await}
{/if}

{#if isRatedMatchmakingGame(game) && page.url.searchParams.get("matchmaking") === "1"}
  {#await import("../matchmaking/RatedMatchmakingDialog.svelte")}
    <span role="status" class="sr-only">マッチングを読み込んでいます…</span>
  {:then rated}
    <rated.default {game} />
  {/await}
{/if}
