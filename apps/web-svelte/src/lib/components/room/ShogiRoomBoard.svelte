<script lang="ts">
  import type { ShogiRoom } from "@tetraboard/protocol";
  import type { ShogiAction, Side } from "@tetraboard/shogi";
  import type { ShogiReplayFrame } from "#lib/replay/standardShogiReplayV1.ts";
  import type { BoardMotionContext } from "#lib/board/motion.svelte.ts";
  import FourShogiBoardLayout from "#lib/board/shogi/FourShogiBoardLayout.svelte";
  import ShogiPlayerCard from "./ShogiPlayerCard.svelte";
  import PlayerCardView from "./PlayerCardView.svelte";

  let { room, viewerSide, frame, index, motion, canPlay, onAction }: {
    room: ShogiRoom;
    viewerSide: Side;
    frame: ShogiReplayFrame | null;
    index: number;
    motion: BoardMotionContext | null;
    canPlay: boolean;
    onAction: (action: ShogiAction) => void;
  } = $props();
  const game = $derived(room.game ?? room.lastRound?.game);
  const displayed = $derived(frame?.game ?? room.game);
</script>

{#snippet card(side: Side)}
  {@const player = room.players.find((p) => p.id === game?.players[side])}
  {@const self = side === viewerSide}
  {@const position = self ? "bottom" : "top"}
  {#if player}
    {#if displayed}
      <ShogiPlayerCard
        game="shogi"
        {player}
        {side}
        {position}
        {self}
        host={false}
        state={displayed}
        current={room.game?.turn === side}
      />
    {:else}
      <PlayerCardView game="shogi" {player} {position} {self} host={false}>
        {#snippet score()}{/snippet}
      </PlayerCardView>
    {/if}
  {/if}
{/snippet}
{#snippet south()}{@render card("south")}{/snippet}
{#snippet north()}{@render card("north")}{/snippet}
{#if game}
  <FourShogiBoardLayout
    standard
    game={frame?.game ?? game}
    {viewerSide}
    {motion}
    revision={`${room.roundId ?? room.lastRound?.roundId ?? "waiting"}:${room.positionRevision}:${index}`}
    canPlay={canPlay && !frame}
    promotionContext={room.status === "playing" && !frame ? {
      instanceId: room.instanceId,
      playerId: game.players[viewerSide],
      roundId: room.roundId,
      positionRevision: room.positionRevision,
      side: viewerSide,
      confirmed: true,
    } : undefined}
    legalActions={room.legalActions}
    playerCards={{ south, north }}
    checkState={frame?.checkState ?? room.checkState}
    {onAction}
  />
{/if}
