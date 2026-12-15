<script lang="ts">
  import { untrack } from "svelte";
  import * as twoPlayer from "@tetraboard/gomoku";
  import * as fourPlayer from "@tetraboard/four-gomoku";
  import GomokuBoard from "#lib/board/gomoku/GomokuBoard.svelte";
  import type { GomokuAppearanceId } from "#lib/board/gomoku/palettes.ts";
  import type { QuarterTurn } from "#lib/board/rotation.ts";
  import Button from "#lib/components/ui/Button.svelte";
  let {
    four,
    title,
    rotation = 0,
    appearance,
    initial = false,
  }: {
    four: boolean;
    title: string;
    rotation?: QuarterTurn;
    appearance?: GomokuAppearanceId;
    initial?: boolean;
  } = $props();
  type Game = twoPlayer.GomokuState | fourPlayer.FourGomokuState;
  function play(state: Game, position: twoPlayer.Position) {
    const action = { type: "placeStone" as const, position };
    const result =
      "mode" in state
        ? fourPlayer.applyAction(state, action)
        : twoPlayer.applyAction(state, action);
    return result.ok ? result.state : state;
  }
  function start() {
    let state: Game = four
      ? fourPlayer.createInitialState("singles")
      : twoPlayer.createInitialState();
    if (!initial) {
      for (const position of [
        { x: 7, y: 7 },
        { x: 8, y: 7 },
        { x: 8, y: 8 },
        { x: 6, y: 6 },
      ])
        state = play(state, position);
    }
    return state;
  }
  let game = $state.raw(untrack(start));
</script>

<div>
  <div class="flex items-center justify-between gap-2">
    <h3>{title}</h3>
    <Button appearance="quiet" size="compact" onclick={() => (game = start())}>最初に戻す</Button>
  </div>
  <GomokuBoard
    {game}
    {rotation}
    {appearance}
    label={four ? "四人五目並べの盤面" : "五目並べの盤面"}
    canPlay={game.status === "playing"}
    motion={{ scope: "example", moveNumber: game.moveNumber }}
    onPlaceStone={(position) => (game = play(game, position))}
  />
</div>
