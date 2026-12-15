<script lang="ts">
  import { onMount } from "svelte";
  import {
    gameRankingContracts,
    isRatedMatchmakingGame,
    previewRankingsSchema,
    type PreviewRankings,
    type RoomMode,
    previewReversiRankingsSchema,
    ratingRankingContracts,
    type PreviewReversiRankings,
    type RatingRankings,
  } from "@tetraboard/protocol";
  import { gameCatalog } from "@tetraboard/protocol/games";
  import type { LobbyGame } from "../../../params/lobbyGame.ts";
  import { gameThemes } from "#lib/appTheme.ts";
  import { useProfiles } from "../players/profiles.svelte.ts";
  import { includesRatedStats, statsScopeLabel } from "../players/statsPresentation.ts";
  import PlayerAvatar from "../players/PlayerAvatar.svelte";
  import PlayerProfileTrigger from "../players/PlayerProfileTrigger.svelte";
  import Button from "../ui/Button.svelte";
  import Icon from "../ui/Icon.svelte";
  import Modal from "../ui/Modal.svelte";
  import Skeleton from "../ui/Skeleton.svelte";
  import { nextFocus } from "../ui/focus.ts";
  import Tabs from "../ui/Tabs.svelte";
  let { game, mobile }: { game: LobbyGame; mobile: boolean } = $props();
  const profiles = useProfiles();
  const hasModes = $derived(gameCatalog[game].hasModes);
  const rated = $derived(isRatedMatchmakingGame(game));
  const modes = [
    { value: "singles", label: "シングルス" },
    { value: "doubles", label: "ダブルス" },
  ];
  let mode = $state<RoomMode>("singles");
  function metrics(mode: RoomMode) {
    const items = [
      { value: "wins", label: hasModes && mode === "singles" ? "優勝数" : "勝利数" },
      { value: "total", label: "対局数" },
    ];
    if (mode === "singles") {
      if (rated) items.unshift({ value: "rating", label: "レート" });
      if (game === "four-shogi") items.push({ value: "knockouts", label: "撃破数" });
    }
    return items;
  }
  const items = $derived(metrics(mode));
  const previewItems = $derived(metrics("singles").slice(0, 2));
  const id = $props.id();
  function move(event: KeyboardEvent, index: number) {
    const next = nextFocus(previewItems, index, event.key, true);
    if (next === undefined) return;
    event.preventDefault();
    document.getElementById(id + "-tab-" + next)?.focus();
  }
  let rankings = $state.raw<PreviewReversiRankings | PreviewRankings>();
  let rating = $state.raw<RatingRankings>();
  let loading = $state({ rating: true, stats: true });
  let error = $state({ rating: false, stats: false });
  let refreshing = $state(false);
  let open = $state(false);
  let metric = $derived(rated ? "rating" : "wins");
  let detail = $derived(rated ? "rating" : "wins");
  function selectMode(next: string | undefined) {
    if (next !== "singles" && next !== "doubles") return;
    if (next === mode) return;
    mode = next;
    detail = rated && mode === "singles" ? "rating" : "wins";
  }
  let paused = $state(false);
  let hovered = $state(false);
  let focused = $state(false);
  let hidden = $state(document.hidden);
  let phase = $state<"idle" | "out" | "in">("idle");
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let timer: ReturnType<typeof setTimeout>;
  const controller = new AbortController();
  async function load(key: "rating" | "stats") {
    loading[key] = true;
    try {
      const signal = controller.signal;
      if (key === "rating") {
        if (!isRatedMatchmakingGame(game)) return;
        const contract = ratingRankingContracts[game];
        const response = await fetch("/api" + contract.path, { cache: "no-store", signal });
        if (!response.ok) throw response;
        rating = contract.response.parse(await response.json());
      } else {
        const query = new URLSearchParams({ profilePreview: "1" });
        if (game === "four-shogi") query.set("includeKnockouts", "1");
        const response = await fetch(`/api${gameRankingContracts[game].path}?${query}`, {
          cache: "no-store",
          signal,
        });
        if (!response.ok) throw response;
        rankings = (hasModes ? previewRankingsSchema : previewReversiRankingsSchema).parse(
          await response.json(),
        );
      }
      error[key] = false;
    } catch {
      error[key] = true;
    } finally {
      loading[key] = false;
    }
  }
  async function refresh() {
    refreshing = true;
    error.stats = error.rating = false;
    await Promise.all([load("stats"), load("rating")]);
    refreshing = false;
  }
  function select(value: string) {
    clearTimeout(timer);
    if (motion.matches) {
      metric = value;
      phase = "idle";
      return;
    }
    phase = "out";
    timer = setTimeout(() => {
      metric = value;
      phase = "in";
      timer = setTimeout(() => (phase = "idle"), 150);
    }, 100);
  }
  onMount(() => {
    const visible = () => (hidden = document.hidden);
    document.addEventListener("visibilitychange", visible);
    void load("stats");
    void load("rating");
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", visible);
    };
  });
  $effect(() => {
    if (mobile) {
      open = false;
      mode = "singles";
      detail = rated ? "rating" : "wins";
    }
  });
  $effect(() => {
    if (
      mobile ||
      !rankings ||
      !rating?.entries.length ||
      hovered ||
      focused ||
      paused ||
      open ||
      hidden ||
      profiles.active.id ||
      phase !== "idle"
    )
      return;
    const next = metric === "rating" ? "wins" : "rating";
    const id = setTimeout(() => select(next), 10000);
    return () => clearTimeout(id);
  });
  function entriesFor(value: string, mode: RoomMode) {
    if (value === "rating") return rating?.entries;
    if (!rankings) return;
    if ("wins" in rankings) return value === "total" ? rankings.total : rankings.wins;
    if (value === "knockouts") return rankings.singles.knockouts;
    if (value === "total") return rankings[mode].total;
    return mode === "singles" ? rankings.singles.first : rankings.doubles.wins;
  }
</script>

{#snippet content(value: string, preview = false)}
  {@const key = value === "rating" ? "rating" : "stats"}
  {@const selectedMode = preview ? "singles" : mode}
  {@const entries = entriesFor(value, selectedMode)}
  {@const label = (preview ? previewItems : items).find((item) => item.value === value)?.label}
  <div class="flex flex-col gap-3">
    <h3 class={preview ? "sr-only" : "text-sm font-semibold text-muted"}>{label}</h3>
    <div class={preview ? "min-h-36 [@media(max-width:767px)]:min-h-33" : "contents"}>
      {#if loading[key]}<p role="status" class={preview ? "sr-only" : "text-sm text-muted"}>
          ランキングを読み込んでいます…
        </p>
        {#if preview && !entries}{#each [0, 1, 2] as _}<div
              class="flex items-center gap-2 h-12"
              aria-hidden="true"
            >
              <Skeleton class="h-3 w-8" /><Skeleton class="size-8 rounded-full" /><Skeleton
                class="h-3 w-1/3"
              /><Skeleton class="ml-auto h-3 w-8" />
            </div>{/each}{/if}
      {/if}
      {#if entries && !(preview && !entries.length && error[key])}
        {#if entries.length}
          <ol
            aria-label="{label}ランキング"
            class={["m-0 flex flex-col p-0 list-none", !preview && "gap-3"]}
          >
            {#each entries.slice(0, preview ? 3 : 10) as entry}
              {@const target = entry.profileId
                ? { source: "profile" as const, profileId: entry.profileId }
                : undefined}
              <li
                class={[
                  "flex min-w-0 items-center gap-2 border-b border-solid border-line text-sm last:border-0",
                  preview ? "h-12" : "py-3",
                ]}
              >
                <span class="w-8 shrink-0 text-muted text-xs tabular-nums">{entry.rank}位</span>
                <PlayerProfileTrigger {target} {game} mode={selectedMode} label={entry.name}>
                  <PlayerAvatar
                    appearance={{ kind: "human", avatarUrl: entry.avatarUrl }}
                    {target}
                    label="{entry.name}のアイコン"
                    class="size-8"
                  />
                </PlayerProfileTrigger>
                <span class={["min-w-0 flex-1 font-semibold", !preview && "break-words"]}>
                  <PlayerProfileTrigger
                    {target}
                    {game}
                    mode={selectedMode}
                    label={entry.name}
                    class={preview ? "block max-w-full truncate" : undefined}
                  >
                    {entry.name}{#if entry.isGuest}<span
                        class="ml-1 text-xs font-normal text-muted"
                      >
                        ゲスト
                      </span>{/if}
                  </PlayerProfileTrigger>
                </span>
                <span class="shrink-0 font-semibold tabular-nums">
                  {entry.value}{#if value !== "rating"}<span
                      class="ml-1 text-xs font-normal text-muted"
                    >
                      {value === "total" ? "局" : value === "knockouts" ? "人" : "回"}
                    </span>{/if}
                </span>
              </li>
            {/each}
          </ol>
        {:else}<p class="text-sm text-muted">
            {value === "rating"
              ? "まだ認定を完了したプレイヤーがいません。"
              : "まだランキングの対象者がいません。"}
          </p>{/if}
      {/if}
      {#if value === "knockouts" && rankings && !entries && !loading.stats}
        <p class="text-sm text-muted">撃破数ランキングは現在表示できません。</p>
      {/if}
      {#if error[key]}<div class="flex flex-col items-start gap-2">
          <p role="alert" class="text-sm text-danger">
            {key === "rating" ? "レート" : ""}ランキングを取得できませんでした。
          </p>
          <Button
            appearance="secondary"
            size="compact"
            disabled={loading[key]}
            pending={loading[key]}
            onclick={() => load(key)}
          >
            再試行
          </Button>
        </div>{/if}
    </div>
  </div>
{/snippet}
{#snippet details()}
  <div class="flex flex-col gap-4">
    <p class="text-xs text-muted">
      {detail === "rating" ? "現在のレート" : statsScopeLabel(game, mode)}
    </p>
    <p class="text-xs text-muted">
      {detail === "rating"
        ? "認定5局を終えたプレイヤーの現在のレートです。CPU補充のレート戦も反映します。"
        : includesRatedStats(game, mode)
          ? "対人戦とレート戦で、アカウントで参加した人の成績を集計します。CPU補充のレート戦も対象です。対戦相手にゲストがいても対象です。"
          : "CPUを含まない対局で、アカウントで参加したユーザーの成績を集計します。対戦相手にゲストがいても対象です。"}
    </p>
    {#snippet metricTabs()}
      <Tabs {items} label="ランキングの集計項目" bind:value={detail}>
        {#snippet children(value)}<div class="pt-2">{@render content(value)}</div>{/snippet}
      </Tabs>
    {/snippet}
    {#if hasModes}
      <Tabs items={modes} label="ランキングの対局モード" bind:value={() => mode, selectMode}>
        {#snippet children()}<div class={mobile ? "pt-2" : "pt-4"}>
            {@render metricTabs()}
          </div>{/snippet}
      </Tabs>
    {:else}
      {@render metricTabs()}
    {/if}
    <Button
      appearance="quiet"
      size="compact"
      disabled={loading.stats || loading.rating}
      pending={refreshing}
      onclick={refresh}
    >
      <Icon name="refresh" />更新
    </Button>
  </div>
{/snippet}
{#if mobile}
  <div
    class="card card--default rounded-panel border border-line bg-white shadow-panel gap-3 p-3 [@media(max-width:374px)]:[&_[aria-label='ランキングの集計項目']_[role=tab]]:px-2"
  >
    <h2 class="text-lg font-bold">ランキング</h2>
    {@render details()}
  </div>
{:else}
  <section
    aria-labelledby="lobby-rankings-title"
    class="min-w-0"
    onpointerenter={(e) => (hovered = e.pointerType !== "touch")}
    onpointerleave={() => (hovered = false)}
    onfocusin={() => (focused = true)}
    onfocusout={(e) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) focused = false;
    }}
  >
    <div
      class="card card--default rounded-panel border border-line bg-white shadow-panel gap-4 p-5"
    >
      <div class="flex items-center justify-between gap-2">
        <h2 id="lobby-rankings-title" class="inline-flex items-center gap-2 text-lg font-bold">
          <Icon name="trophy" />ランキング
        </h2>
        <Button
          appearance="quiet"
          size="compact"
          class="px-0! text-xs"
          onclick={() => {
            mode = "singles";
            detail = metric;
            open = true;
          }}
        >
          もっと見る
        </Button>
      </div>
      {#if rated}
        <div class="tabs" data-orientation="horizontal">
          <div class="flex min-w-0 items-center gap-1">
            <div
              role="tablist"
              aria-label="ランキングの集計項目"
              class="flex w-fit min-w-0 shrink-0"
            >
              {#each previewItems as item, i (item.value)}
                {@const active = item.value === metric}
                <button
                  type="button"
                  role="tab"
                  id="{id}-tab-{i}"
                  aria-controls="{id}-panel-{i}"
                  aria-selected={active}
                  tabindex={active ? 0 : -1}
                  onfocus={() => select(item.value)}
                  onclick={() => select(item.value)}
                  onkeydown={(event) => move(event, i)}
                  class="flex min-h-11 w-auto flex-none cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 font-[650] text-muted focus-visible:outline-3 focus-visible:outline-focus focus-visible:outline-offset-2"
                >
                  <span
                    class={[
                      "flex h-8 items-center rounded-full px-3 text-xs whitespace-nowrap",
                      active && "bg-brand/10 text-brand",
                    ]}
                  >
                    {item.label}
                  </span>
                </button>
              {/each}
            </div>
            <Button
              appearance="quiet"
              size="compact"
              class="size-11 min-h-11! p-0!"
              label={paused ? "ランキングの自動切替を再開" : "ランキングの自動切替を停止"}
              pressed={paused}
              onclick={() => (paused = !paused)}
            >
              <Icon name={paused ? "play" : "pause"} />
            </Button>
            {#if hasModes}<span class="ml-auto text-xs whitespace-nowrap text-muted">
                シングルス
              </span>{/if}
          </div>
          {#each previewItems as item, i (item.value)}
            <div
              role="tabpanel"
              id="{id}-panel-{i}"
              aria-labelledby="{id}-tab-{i}"
              class="tabs__panel min-h-0 min-w-0"
              tabindex="0"
              hidden={item.value !== metric}
            >
              {#if item.value === metric}
                <div
                  class={phase === "out"
                    ? "transition-opacity duration-100 ease-out motion-safe:opacity-0"
                    : phase === "in"
                      ? "motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-[4px] motion-safe:duration-150"
                      : ""}
                >
                  {@render content(item.value, true)}
                </div>
              {/if}
            </div>
          {/each}
        </div>
      {:else}
        <p class="text-xs text-muted">
          {hasModes ? "シングルス・優勝数" : "勝利数"}（{statsScopeLabel(game, "singles")}）
        </p>
        {@render content("wins", true)}
      {/if}
    </div>
    {#if open}<Modal title="ランキング" theme={gameThemes[game]} bind:open>
        {@render details()}
      </Modal>{/if}
  </section>
{/if}
