<script lang="ts">
  import { navigating, page } from "$app/state";
  import type { MatchSummary } from "@tetraboard/protocol";
  import { gameCatalog } from "@tetraboard/protocol/games";
  import { followWithState } from "#lib/client/linkState.ts";
  import type { matchHistoryGroups } from "./matchHistoryGroups.ts";
  import { formatMatchDate } from "./matchDatePresentation.ts";
  import PlayerProfileTrigger from "../players/PlayerProfileTrigger.svelte";
  import PlayerAvatar from "../players/PlayerAvatar.svelte";
  import MatchKindBadge from "../ui/MatchKindBadge.svelte";
  import GameBadge from "../ui/GameBadge.svelte";
  import Button from "../ui/Button.svelte";

  let {
    groups,
    match,
    to,
    class: className,
    relativeToMs,
    showGame = true,
  }: {
    groups: ReturnType<typeof matchHistoryGroups>;
    match: MatchSummary;
    to: string;
    class?: string;
    relativeToMs?: number;
    showGame?: boolean;
  } = $props();
  const absoluteDate = $derived(formatMatchDate(match.startedAtMs));
  const mode = $derived(match.mode === "singles" ? "シングルス" : "ダブルス");
  const gameLabel = $derived(
    gameCatalog[match.game].name + (gameCatalog[match.game].hasModes ? "・" + mode : ""),
  );
  const hasCpu = $derived(match.participants.some((p) => p.kind === "cpu"));
  const singles = $derived(!("mode" in match.result) || match.result.mode === "singles");
</script>

<article
  aria-label={`${absoluteDate} ${gameLabel}の対局`}
  class={[
    "flex min-w-0 flex-col gap-3 rounded-control border border-solid border-line bg-white p-3",
    className,
  ]}
>
  <div class="flex flex-wrap items-center gap-x-1 gap-y-1 text-xs text-muted">
    <time datetime={new Date(match.startedAtMs).toISOString()} title={absoluteDate}>
      {formatMatchDate(match.startedAtMs, relativeToMs)}
    </time>
    {#if showGame}<GameBadge game={match.game} />{/if}
    {#if match.mode}<span>{mode}</span>{/if}
    <MatchKindBadge kind={match.matchKind} />
  </div>
  <ol
    class={[
      "m-0 list-none p-0",
      singles ? "grid grid-cols-2 gap-x-3 gap-y-2" : "flex flex-col gap-2",
    ]}
  >
    {#each groups as group (group.players[0]!.player.id)}
      <li
        class={singles
          ? "flex min-w-0 flex-1 shrink items-center justify-start gap-1.5 whitespace-normal"
          : "grid grid-cols-[48px_minmax(0,1fr)_minmax(0,1fr)] items-center gap-1.5"}
      >
        <span
          class={[
            "text-xs font-bold",
            singles && "w-7 shrink-0",
            group.emphasized ? "text-brand" : "text-muted",
          ]}
        >
          {group.label}
        </span>
        {#each group.players as { player, cpu, longName } (player.id)}
          {@const target =
            player.kind === "human" && player.retired
              ? null
              : { source: "match" as const, matchId: match.id, playerId: player.id }}

          <PlayerProfileTrigger
            {target}
            localProfile={cpu}
            game={match.game}
            mode={match.mode ?? "singles"}
            label={player.name}
            class="flex min-w-0 flex-1 shrink items-center justify-start gap-1.5 whitespace-normal"
          >
            <PlayerAvatar
              appearance={cpu ?? {
                kind: "human",
                avatarUrl: player.kind === "human" ? player.avatarUrl : null,
              }}
              {target}
              label={player.name + "のアイコン"}
              class="size-6 [&_svg]:size-4"
            />
            <span
              class={[
                "min-w-0 flex-1 font-semibold leading-4 whitespace-normal wrap-anywhere",
                longName ? "text-[10px]" : "text-xs",
              ]}
            >
              {player.name}
            </span>
          </PlayerProfileTrigger>
        {/each}
      </li>
    {/each}
  </ol>
  <div class="mt-auto flex flex-wrap items-center justify-between gap-2">
    <!-- prettier-ignore -->
    <span class="text-[11px] text-muted"
      >{hasCpu ? "CPUあり" : "対人戦"}{#if match.moveCount !== undefined}<span
        class="ml-2 tabular-nums">{match.moveCount}手</span
      >{/if}</span>
    <Button
      size="compact"
      appearance="secondary"
      href={to}
      pending={navigating.to?.url.pathname === to}
      onclick={(event) => followWithState(event, to, page.state)}
    >
      棋譜を見る
    </Button>
  </div>
</article>
