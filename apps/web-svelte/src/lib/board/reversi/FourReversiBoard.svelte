<script lang="ts">
  import type { FourReversiState, Position } from "@tetraboard/four-reversi";
  import { boardPositionForDisplay, type QuarterTurn } from "../rotation.ts";
  import { boardMotion, type BoardMotionContext } from "../motion.svelte.ts";
  import { colorNames } from "../stonePresentation.ts";
  import type { reversiAppearanceLabels } from "./appearance.ts";
  import Stone from "./Stone.svelte";
  let {
    game,
    legalMoves,
    canPlay,
    onPlaceStone,
    rotation = 0,
    label = "四人リバーシの盤面",
    motion,
    appearance = "classic",
  }: {
    appearance?: keyof typeof reversiAppearanceLabels;
    motion?: BoardMotionContext | null;
    rotation?: QuarterTurn;
    game: Pick<FourReversiState, "board" | "lastMove">;
    label?: string;
    legalMoves: Position[];
    canPlay: boolean;
    onPlaceStone: (position: Position) => void;
  } = $props();
  let board: HTMLDivElement;
  boardMotion(
    () => board,
    () => ({
      context: motion,
      orientation: rotation,
      cells: game.board,
      destination: game.lastMove,
      flip: true,
    }),
  );
</script>

<div
  bind:this={board}
  class="reversi-board [grid-area:board] w-[var(--board-size)] aspect-square place-self-center grid grid-cols-8 grid-rows-8 bg-[#238657] border-2 border-solid border-[#175c3d] rounded-[3px] shadow-[0_10px_25px_#19402a20] overflow-hidden"
  data-reversi-appearance={appearance}
  role="group"
  aria-label={label}
>
  {#each { length: 64 } as _, i}
    {@const { x, y } = boardPositionForDisplay({ x: i % 8, y: Math.floor(i / 8) }, 8, rotation)}
    {@const cell = game.board[y]![x]}
    {@const legal = canPlay && legalMoves.some((move) => move.x === x && move.y === y)}
    {@const lastMove = game.lastMove?.x === x && game.lastMove.y === y}
    <button
      type="button"
      class={`reversi-square relative grid place-items-center w-full h-full min-w-0 min-h-0 p-0 border-0 border-r border-b border-solid border-[#185c407a] rounded-none bg-transparent text-white transform-none [&:nth-child(8n)]:border-r-0 [&:nth-last-child(-n+8)]:border-b-0 disabled:opacity-100 enabled:cursor-pointer enabled:hover:bg-[#aee5aa35] focus-visible:z-[1]${lastMove ? " after:content-[''] after:absolute after:inset-0 after:border-[3px] after:border-solid after:border-[#ffad32] after:pointer-events-none" : ""}`}
      aria-label={`${"ABCDEFGH"[x]}${y + 1}：${cell ? colorNames[cell] : "空き"}${legal ? "、置けます" : ""}${lastMove ? "、直前の手" : ""}`}
      disabled={!legal}
      onclick={() => onPlaceStone({ x, y })}
    >
      {#if cell}<Stone color={cell} square={`${x},${y}`} className="absolute inset-[12%]" />{/if}
      {#if legal}<span
          class="reversi-legal-move absolute block w-[17%] aspect-square rounded-full bg-[#daf1d4a3]"
          aria-hidden="true"
        ></span>{/if}
    </button>
  {/each}
</div>

<style>
  :global {
    .reversi-board > .reversi-square:focus-visible {
      outline: 3px solid var(--reversi-focus, #fff4a8);
      outline-offset: -4px;
    }
    .reversi-board[data-reversi-appearance="walnut"] {
      --reversi-grid: #503723;
      --reversi-focus: #fff8b6;
      --reversi-hint: #ffebc9;
      --reversi-hover: #ffdcab44;
      background: repeating-linear-gradient(
        3deg,
        #825637 0px,
        #825637 2px,
        #85593b 3px,
        #865b3b 9px,
        #8a5e3e 14px
      );
      border-color: #513721;
    }

    .reversi-board[data-reversi-appearance="slate"] {
      --reversi-grid: #71899d;
      --reversi-focus: #a2f5ff;
      --reversi-hint: #bcf3f5;
      --reversi-hover: #9de5e335;
      background: linear-gradient(145deg, #344b60, #223449);
      border-color: #182936;
    }

    .reversi-board:is([data-reversi-appearance="walnut"], [data-reversi-appearance="slate"])
      > .reversi-square {
      border-color: var(--reversi-grid);
    }

    .reversi-board:is([data-reversi-appearance="walnut"], [data-reversi-appearance="slate"])
      > .reversi-square:enabled:hover {
      background-color: var(--reversi-hover);
    }

    .reversi-board:is([data-reversi-appearance="walnut"], [data-reversi-appearance="slate"])
      .reversi-legal-move {
      background-color: var(--reversi-hint);
    }

    [data-reversi-appearance="walnut"] .stone {
      --stone-black: linear-gradient(145deg, #434541, #151713 75%);
      --stone-white: linear-gradient(145deg, #fffbed, #eadfc7);
      --stone-red: linear-gradient(145deg, #f27464, #ac3629);
      --stone-blue: linear-gradient(145deg, #7bb9f5, #285d9e);
      box-shadow:
        inset 0 0 0 2px #ffffff55,
        inset 0 -4px 3px #0004,
        0 2px 2px #25140d77;
    }

    [data-reversi-appearance="slate"] .stone {
      --stone-black: linear-gradient(#151c23, #151c23);
      --stone-white: linear-gradient(#f6f8fb, #f6f8fb);
      --stone-red: linear-gradient(#ff7c80, #ff7c80);
      --stone-blue: linear-gradient(#70bdff, #70bdff);
      border-color: #b6cada;
      box-shadow:
        inset 0 0 0 2px #10203166,
        0 1px 2px #0006;
    }
  }
</style>
