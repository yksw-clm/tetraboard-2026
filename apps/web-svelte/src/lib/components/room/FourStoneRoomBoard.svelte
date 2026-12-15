<script lang="ts">
  import type { Snippet } from "svelte";
  import type { FourGomokuRoom, FourReversiRoom } from "@tetraboard/protocol";
  import { colorNames } from "#lib/board/stonePresentation.ts";
  import RoomBoardLayout from "./RoomBoardLayout.svelte";
  import StonePlayerCard from "./StonePlayerCard.svelte";
  import PlayerCardView from "./PlayerCardView.svelte";
  let {
    room,
    selfPlayerId,
    children,
  }: {
    room: FourGomokuRoom | FourReversiRoom;
    selfPlayerId: string;
    children: Snippet;
  } = $props();

  const positions = ["bottom", "left", "top", "right"] as const;
  // 練習の参加者は終局後も黒・白・赤・青の順です。
  const anchor = $derived(room.players.findIndex((p) => p.id === selfPlayerId));
  const seats = $derived([...room.players.slice(anchor), ...room.players.slice(0, anchor)]);
  const passes = $derived(
    room.game && "consecutivePasses" in room.game ? room.game.consecutivePasses : [],
  );
</script>

<RoomBoardLayout hasNotice={passes.length > 0}>
  {#each seats as player, i (player.id)}
    {@const position = positions[i]!}
    {@const self = player.id === selfPlayerId}
    {#if room.status === "playing" && player.color}
      <StonePlayerCard
        {position}
        {player}
        {self}
        host={false}
        game={room.settings.game}
        mode={room.settings.mode}
        state={room.game}
        color={player.color}
        current={room.game.turn === player.color}
        eliminations={room.eliminations}
      />
    {:else}
      <PlayerCardView
        {position}
        {player}
        {self}
        host={false}
        game={room.settings.game}
        mode={room.settings.mode}
      >
        {#snippet score()}{/snippet}
      </PlayerCardView>
    {/if}
  {/each}
  {@render children()}
  {#if passes.length}
    <p
      class="absolute bottom-0 w-full group-data-[with-status=true]/board-layout:static group-data-[with-status=true]/board-layout:col-span-full group-data-[with-status=true]/board-layout:row-start-4 text-center text-[11px] text-[#536d5c] pointer-events-none [@media(max-width:767px)]:static [@media(max-width:767px)]:col-span-full [@media(max-width:767px)]:text-[10px]"
      role="status"
    >
      自動パス：{passes.map((color) => colorNames[color]).join(" → ")}
    </p>
  {/if}
</RoomBoardLayout>
