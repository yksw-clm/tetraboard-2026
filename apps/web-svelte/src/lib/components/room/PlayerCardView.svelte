<script lang="ts">
  import type { ComponentProps, Snippet } from "svelte";
  import {
    cpuPlayerAppearance,
    type GameId,
    type PlayerProfileTarget,
    type RoomMode,
    type MatchHistoryParticipant,
    type Room,
  } from "@tetraboard/protocol";
  import PlayerCard from "../ui/PlayerCard.svelte";
  import PlayerProfileTrigger from "../players/PlayerProfileTrigger.svelte";
  import PlayerAvatar from "../players/PlayerAvatar.svelte";
  import PlayerRankBadge from "./PlayerRankBadge.svelte";
  let {
    player,
    position,
    game,
    target,
    mode = "singles",
    self,
    host,
    rank,
    score,
    clock,
    connected,
    current,
  }: {
    position: "top" | "bottom" | "left" | "right";
    player: MatchHistoryParticipant | Room["players"][number];
    game: GameId;
    target?: PlayerProfileTarget;
    mode?: RoomMode;
    host?: boolean;
    self: boolean;
    rank?: { rank: number; label: string } | null;
    score: Snippet;
    clock?: ComponentProps<typeof PlayerCard>["clock"];
    connected?: boolean;
    current?: boolean;
  } = $props();
  const shogi = $derived(game.endsWith("shogi"));
  const profile = $derived(player.kind === "human" && player.retired ? null : target);
  const cpu = $derived(player.kind === "cpu" ? cpuPlayerAppearance(player) : undefined);
  const name = $derived(
    player.kind === "cpu" ? (cpu?.name ?? "CPU Lv" + player.level) : player.name,
  );
</script>

{#snippet badge()}
  {#if rank}
    <PlayerRankBadge
      {...rank}
      class={`[@container(max-width:160px)]:px-[3px] ${shogi ? "text-[clamp(7px,4cqw,11px)]" : "text-[clamp(8px,5cqw,12px)]"}`}
    />
  {/if}
{/snippet}
<PlayerCard
  {name}
  {position}
  {shogi}
  standard={game === "shogi"}
  {self}
  host={host ?? ("seat" in player && player.seat === 0)}
  {connected}
  {current}
  {clock}
  {score}
  rank={rank ? badge : undefined}
>
  {#snippet nameContent()}
    <PlayerProfileTrigger
      playerCard="name"
      target={profile}
      localProfile={cpu}
      {game}
      {mode}
      label={name}
    >
      {name}
    </PlayerProfileTrigger>
    {#if cpu?.name}<span class="ml-1 rounded bg-surface-muted px-1 text-[10px] font-normal">
        CPU
      </span>{/if}
  {/snippet}
  {#snippet avatar()}
    <PlayerProfileTrigger
      playerCard="avatar"
      target={profile}
      localProfile={cpu}
      {game}
      {mode}
      label={name}
    >
      <PlayerAvatar
        appearance={cpu ?? {
          kind: "human",
          avatarUrl: player.kind === "human" ? player.avatarUrl : null,
        }}
        target={profile}
        class="size-full"
        playerCard
      />
    </PlayerProfileTrigger>
  {/snippet}
</PlayerCard>
