<script lang="ts">
  import type { Snippet } from "svelte";
  import type { GomokuRoom, ReversiRoom } from "@tetraboard/protocol";
  import Layout from "#lib/board/reversi/ReversiBoardLayout.svelte";
  import PlayerCard from "../ui/PlayerCard.svelte";
  import StonePlayerCard from "./StonePlayerCard.svelte";
  import PlayerCardView from "./PlayerCardView.svelte";
  let {
    room,
    selfPlayerId,
    children,
  }: { room: GomokuRoom | ReversiRoom; selfPlayerId?: string; children: Snippet } = $props();
  const anchor = $derived(
    room.players.find((p) => p.id === selfPlayerId) ??
      (room.status === "playing" ? room.players.find((p) => p.color === "black") : room.players[0]),
  );
  const seats = $derived([
    anchor ?? null,
    room.players.find((p) => p.id !== anchor?.id) ?? null,
  ]);
</script>

<Layout>
  {#each seats as player, index (player?.id ?? index)}
    {@const position = index === 0 ? "bottom" : "top"}
    {@const self = player !== null && player.id === selfPlayerId}
    {#if !player}
      <PlayerCard {position} />
    {:else if room.status === "playing" && player.color}
      <StonePlayerCard
        {player}
        {position}
        {self}
        host={false}
        game={room.settings.game}
        state={room.game}
        color={player.color}
        current={room.game.turn === player.color}
      />
    {:else}
      <PlayerCardView {player} {position} {self} host={false} game={room.settings.game}>
        {#snippet score()}{/snippet}
      </PlayerCardView>
    {/if}
  {/each}
  {@render children()}
</Layout>
