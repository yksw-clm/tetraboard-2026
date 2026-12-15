<script lang="ts">
  import { untrack } from "svelte";
  import * as twoPlayer from "@tetraboard/reversi";
  import * as fourPlayer from "@tetraboard/four-reversi";
  import FourReversiBoard from "#lib/board/reversi/FourReversiBoard.svelte";
  import type { reversiAppearanceLabels } from "#lib/board/reversi/appearance.ts";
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
    appearance?: keyof typeof reversiAppearanceLabels;
    initial?: boolean;
  } = $props();
  type Game = twoPlayer.ReversiState | fourPlayer.FourReversiState;
  function moves(state: Game) {
    return "mode" in state ? fourPlayer.getLegalMoves(state) : twoPlayer.getLegalMoves(state);
  }
  function play(state: Game, position: twoPlayer.Position) {
    const action = { type: "placeStone" as const, position };
    const result =
      "mode" in state
        ? fourPlayer.applyAction(state, action)
        : twoPlayer.applyAction(state, action);
    return result.ok ? result.state : state;
  }
  function start() {
    const state = four ? fourPlayer.createInitialState("singles") : twoPlayer.createInitialState();
    return initial ? state : play(state, moves(state)[0]!);
  }
  let game = $state.raw(untrack(start));
</script>

<div class="[--board-size:100%]">
  <div class="flex items-center justify-between gap-2">
    <h3>{title}</h3>
    <Button appearance="quiet" size="compact" onclick={() => (game = start())}>最初に戻す</Button>
  </div>
  <FourReversiBoard
    {game}
    {rotation}
    {appearance}
    legalMoves={moves(game)}
    label={four ? "四人リバーシの盤面" : "リバーシの盤面"}
    canPlay={game.status === "playing"}
    motion={{ scope: "example", moveNumber: game.moveNumber }}
    onPlaceStone={(position) => (game = play(game, position))}
  />
</div>
