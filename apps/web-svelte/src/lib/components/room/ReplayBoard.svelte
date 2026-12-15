<script lang="ts">
  import { useBoardAppearance } from "./boardAppearance.svelte.ts";
  import type { ReplayData } from "#lib/replay/frames.ts";
  import { gameCatalog } from "@tetraboard/protocol/games";
  import { shogiSidePlacement } from "@tetraboard/shogi-ui/presentation";
  import type { Side } from "@tetraboard/four-shogi";
  import { rotatedShogiViewer, type QuarterTurn } from "#lib/board/rotation.ts";
  import ShogiAppearanceProvider from "#lib/board/shogi/ShogiAppearanceProvider.svelte";
  import ShogiBoard from "#lib/board/shogi/FourShogiBoardLayout.svelte";
  import ReversiBoard from "#lib/board/reversi/FourReversiBoard.svelte";
  import GomokuBoard from "#lib/board/gomoku/GomokuBoard.svelte";
  import ReversiBoardLayout from "#lib/board/reversi/ReversiBoardLayout.svelte";
  import RoomBoardLayout from "./RoomBoardLayout.svelte";
  import StonePlayerCard from "./StonePlayerCard.svelte";
  import ShogiPlayerCard from "./ShogiPlayerCard.svelte";

  let { data, index, rotation }: { data: ReplayData; index: number; rotation: QuarterTurn } =
    $props();
  const match = $derived(data.match);
  const pos = $derived(data.frameAt(index)!);
  const label = $derived(gameCatalog[data.game].name + "の盤面");
  const colors = ["black", "white", "red", "blue"];
  const positions = ["bottom", "left", "top", "right"] as const;
  const seats = $derived(
    match.participants
      .filter((p) => "color" in p)
      .sort((a, b) => colors.indexOf(a.color) - colors.indexOf(b.color)),
  );
  const anchor = $derived(
    Math.max(
      0,
      seats.findIndex((p) => p.id === match.selfPlayerId),
    ),
  );
  const self = $derived(match.participants.find((p) => p.id === match.selfPlayerId));
  const viewerSide = $derived(
    rotatedShogiViewer(self && "side" in self ? self.side : "south", rotation),
  );
  function target(playerId: string) {
    return { source: "match" as const, matchId: match.id, playerId };
  }
  const appearance = useBoardAppearance();
</script>

{#snippet loading()}
  <div
    role="status"
    class="absolute inset-0 grid content-start justify-items-center rounded-md bg-default/30 px-2 pt-[12%] text-center text-sm text-default-600"
  >
    盤面を読み込んでいます…
  </div>
{/snippet}
{#snippet card(side: Side)}
  {@const player = match.participants.find((p) => "side" in p && p.side === side)}
  {#if player && (pos.game === "four-shogi" || pos.game === "shogi")}
    <ShogiPlayerCard
      {player}
      {side}
      position={shogiSidePlacement(side, viewerSide)}
      game={pos.game}
      state={pos.frame.game}
      self={player.id === match.selfPlayerId}
      mode={match.settings.mode}
      target={target(player.id)}
    />
  {/if}
{/snippet}
{#snippet south()}{@render card("south")}{/snippet}
{#snippet west()}{@render card("west")}{/snippet}
{#snippet north()}{@render card("north")}{/snippet}
{#snippet east()}{@render card("east")}{/snippet}
{#if pos.game === "four-shogi" || pos.game === "shogi"}
  <ShogiAppearanceProvider
    standard={pos.game === "shogi"}
    selected={appearance?.shogi ?? "classic"}
    spritePlaceholder={loading}
    boardPlaceholder={appearance?.pending ? loading : undefined}
  >
    <ShogiBoard
      standard={pos.game === "shogi"}
      game={pos.frame.game}
      {viewerSide}
      revision={match.id + ":" + index}
      eliminatedHands={pos.game === "four-shogi" ? pos.frame.eliminatedHands : undefined}
      checkState={pos.frame.checkState}
      playerCards={{ south, west, north, east }}
      legalActions={[]}
      canPlay={false}
      onAction={() => {}}
    />
  </ShogiAppearanceProvider>
{:else}
  {@const Layout = seats.length === 2 ? ReversiBoardLayout : RoomBoardLayout}
  <Layout>
    {#each seats as player, i (player.id)}
      <StonePlayerCard
        position={positions[((i - anchor) * (4 / seats.length) + 4 + rotation) % 4]!}
        {player}
        color={player.color}
        game={pos.game}
        state={pos.frame.game}
        self={player.id === match.selfPlayerId}
        mode={match.settings.mode}
        target={target(player.id)}
        eliminations={data.game === "four-reversi" ? data.match.eliminations : undefined}
      />
    {/each}
    {#if appearance?.pending}
      <div class="[grid-area:board] w-[var(--board-size)] aspect-square relative place-self-center">
        {@render loading()}
      </div>
    {:else if pos.game === "reversi" || pos.game === "four-reversi"}
      <ReversiBoard
        appearance={appearance?.reversi}
        {label}
        {rotation}
        game={pos.frame.game}
        legalMoves={[]}
        canPlay={false}
        onPlaceStone={() => {}}
      />
    {:else}
      <GomokuBoard
        appearance={appearance?.selected}
        {label}
        {rotation}
        game={pos.frame.game}
        canPlay={false}
        onPlaceStone={() => {}}
      />
    {/if}
  </Layout>
{/if}
