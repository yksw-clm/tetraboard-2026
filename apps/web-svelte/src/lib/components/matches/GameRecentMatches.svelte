<script lang="ts">
  import type { Snippet } from "svelte";
  import { type GameId, type MatchSummary, cpuPlayerAppearance } from "@tetraboard/protocol";
  import { gameThemes } from "#lib/appTheme.ts";
  import { matchResultGroups } from "./matchSummaryPresentation.ts";
  import { formatMatchDate } from "./matchDatePresentation.ts";
  import PlayerAvatar from "../players/PlayerAvatar.svelte";
  import Icon from "../ui/Icon.svelte";
  import Button from "../ui/Button.svelte";
  import Modal from "../ui/Modal.svelte";
  import MatchKindBadge from "../ui/MatchKindBadge.svelte";
  import Skeleton from "../ui/Skeleton.svelte";
  let {
    game,
    matches,
    now,
    initial,
    loading,
    refreshing,
    humanOnly = $bindable(),
    refresh,
    status,
    MatchHistoryCard,
  }: {
    game: GameId;
    matches: MatchSummary[];
    now: number;
    initial: boolean;
    loading: boolean;
    refreshing: boolean;
    humanOnly: boolean;
    refresh: () => void;
    status: Snippet<[boolean?]>;
    MatchHistoryCard?: typeof import("./MatchHistoryCard.svelte").default;
  } = $props();
  let open = $state(false);
</script>

<section aria-labelledby="recent-matches-title" class="min-w-0">
  <div
    class="card card--default rounded-panel border border-line bg-white shadow-panel gap-3 p-5 [@media(max-width:767px)]:gap-2 [@media(max-width:767px)]:p-3"
  >
    <div class="flex items-center justify-between gap-2">
      <h2 id="recent-matches-title" class="inline-flex items-center gap-2 text-lg font-bold">
        <Icon name="clock" />最近の対局
      </h2>
      <Button
        appearance="quiet"
        size="compact"
        class="px-0! text-xs"
        expanded={open}
        onclick={() => (open = true)}
      >
        もっと見る
      </Button>
    </div>
    <div class="min-h-54 [@media(max-width:767px)]:min-h-45">
      {#if initial}
        {#each [0, 1, 2] as _}<div
            class="flex items-center gap-3 h-18 [@media(max-width:767px)]:h-15"
            aria-hidden="true"
          >
            <Skeleton class="size-8 shrink-0 rounded-full" />
            <div class="flex flex-1 flex-col gap-1.5">
              <Skeleton class="h-3 w-1/2" /><Skeleton class="h-2 w-1/3" /><Skeleton
                class="h-2 w-2/3"
              />
            </div>
          </div>{/each}
      {/if}
      <ul aria-label="最近行われた対局の棋譜" class="m-0 list-none p-0">
        {#each matches.slice(0, 3) as match (match.id)}
          {@const winners = matchResultGroups(match).filter((g) => g.emphasized)}
          {@const first = winners[0]?.players[0]}
          {@const names = winners.flatMap((g) => g.players.map((p) => p.name)).join("・")}
          <li>
            <a
              href="/matches/{match.id}"
              class="flex min-w-0 items-center gap-3 text-ink no-underline hover:bg-surface-muted h-18 [@media(max-width:767px)]:h-15"
            >
              <PlayerAvatar
                target={first?.kind === "human" && !first.retired
                  ? { source: "match", matchId: match.id, playerId: first.id }
                  : undefined}
                appearance={first?.kind === "cpu"
                  ? cpuPlayerAppearance(first)
                  : { kind: "human", avatarUrl: first?.avatarUrl ?? null }}
                class="size-8 shrink-0"
              />
              <span class="min-w-0 flex-1">
                <strong class="block truncate text-sm">
                  {winners.length
                    ? names + "が" + (winners[0]?.label === "優勝" ? "優勝" : "勝利")
                    : "引き分け"}
                </strong>
                <span class="flex min-w-0 items-center gap-1 text-xs text-muted">
                  <MatchKindBadge kind={match.matchKind} /><span class="truncate">
                    {match.mode
                      ? match.mode === "singles"
                        ? "シングルス・"
                        : "ダブルス・"
                      : ""}<time
                      datetime={new Date(match.startedAtMs).toISOString()}
                      title={formatMatchDate(match.startedAtMs)}
                    >
                      {formatMatchDate(match.startedAtMs, now)}
                    </time>
                  </span>
                </span>
                <span class="block truncate text-xs text-muted">
                  {match.participants.map((p) => p.name).join("・")}
                </span>
              </span><Icon name="arrow" class="size-4 shrink-0 text-muted" />
            </a>
          </li>
        {/each}
      </ul>
      {#if !matches.length}{@render status()}{/if}
    </div>
    {#if matches.length}{@render status()}{/if}
  </div>
  {#if open}
    <Modal title="最近の対局" theme={gameThemes[game]} bind:open>
      <div class="flex flex-col gap-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <label class="inline-flex min-h-11 items-center gap-2 text-xs">
            <input type="checkbox" bind:checked={humanOnly} />対人戦のみ
          </label>
          <Button
            appearance="quiet"
            size="compact"
            disabled={loading}
            pending={refreshing}
            onclick={refresh}
          >
            <Icon name="refresh" />更新
          </Button>
        </div>
        <ul aria-label="最近行われた対局の詳細一覧" class="m-0 flex list-none flex-col gap-3 p-0">
          {#if MatchHistoryCard}{#each matches as match (match.id)}<li>
                <MatchHistoryCard
                  {match}
                  to="/matches/{match.id}"
                  showGame={false}
                  relativeToMs={now}
                />
              </li>{/each}{/if}
        </ul>
        {@render status(false)}
      </div>
    </Modal>
  {/if}
</section>
