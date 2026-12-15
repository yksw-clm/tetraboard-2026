<script lang="ts">
  import type { ComponentProps } from "svelte";
  import type { FourShogiRoom } from "@tetraboard/protocol";
  import type { FourShogiAction, Side } from "@tetraboard/four-shogi/game";
  import { shogiSidePlacement } from "@tetraboard/shogi-ui/presentation";
  import type { FourShogiReplayFrame } from "#lib/replay/fourShogiReplayV1.ts";
  import FourShogiBoardLayout from "#lib/board/shogi/FourShogiBoardLayout.svelte";
  import ShogiPlayerCard from "./ShogiPlayerCard.svelte";
  import PlayerCardView from "./PlayerCardView.svelte";
  import { shogiPlayerRank } from "./presentation.ts";

  let {
    room,
    viewerSide,
    frame,
    index = 0,
    eliminatedHands,
    highlights,
    motion,
    canPlay,
    onAction,
    tutorial = false,
  }: Pick<
    ComponentProps<typeof FourShogiBoardLayout>,
    "motion" | "eliminatedHands" | "highlights" | "canPlay"
  > & {
    room: FourShogiRoom;
    viewerSide: Side;
    frame?: FourShogiReplayFrame | null;
    index?: number;
    tutorial?: boolean;
    onAction(action: FourShogiAction): boolean;
  } = $props();
  const game = $derived(room.game ?? room.lastRound?.game);
</script>

{#snippet card(side: Side)}
  {@const player = room.players.find((p) => p.id === game?.players[side])}
  {@const self = side === viewerSide}
  {@const position = shogiSidePlacement(side, viewerSide)}
  {#if player}
    {#if room.game}
      <ShogiPlayerCard
        game="four-shogi"
        {player}
        {side}
        {position}
        {self}
        host={false}
        mode={room.settings.mode}
        state={room.game}
        current={room.game.turn === side}
      />
    {:else}
      <PlayerCardView
        game="four-shogi"
        {player}
        {position}
        {self}
        host={false}
        mode={room.settings.mode}
        rank={frame && shogiPlayerRank(frame.game, side)}
      >
        {#snippet score()}{/snippet}
      </PlayerCardView>
    {/if}
  {/if}
{/snippet}
{#snippet south()}{@render card("south")}{/snippet}
{#snippet west()}{@render card("west")}{/snippet}
{#snippet north()}{@render card("north")}{/snippet}
{#snippet east()}{@render card("east")}{/snippet}
{#if game}
  <FourShogiBoardLayout
    game={frame?.game ?? game}
    {viewerSide}
    {motion}
    {highlights}
    eliminatedHands={frame ? frame.eliminatedHands : eliminatedHands}
    revision={`${room.roundId ?? room.lastRound?.roundId ?? "waiting"}:${room.positionRevision}:${index}`}
    canPlay={canPlay && !frame}
    promotionContext={!tutorial && room.status === "playing" && !frame ? {
      instanceId: room.instanceId,
      playerId: game.players[viewerSide],
      roundId: room.roundId,
      positionRevision: room.positionRevision,
      side: viewerSide,
      confirmed: true,
    } : undefined}
    legalActions={room.legalActions}
    threePlayerAttackForbiddenActions={room.threePlayerAttackForbiddenActions}
    playerCards={{ south, west, north, east }}
    checkState={frame?.checkState ?? room.checkState}
    {onAction}
  />
{/if}
