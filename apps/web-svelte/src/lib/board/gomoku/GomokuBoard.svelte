<script lang="ts">
  import type { FourGomokuState } from "@tetraboard/four-gomoku";
  import type { GomokuState, Position } from "@tetraboard/gomoku";
  import { boardPositionForDisplay, type QuarterTurn } from "../rotation.ts";
  import { boardMotion, type BoardMotionContext } from "../motion.svelte.ts";
  import { colorNames } from "../stonePresentation.ts";
  import { getGomokuPalette, gomokuPalettes, gomokuStoneColors } from "./palettes.ts";
  import GomokuStone from "./GomokuStone.svelte";
  let {
    game,
    appearance,
    rotation = 0,
    canPlay,
    onPlaceStone,
    label = "五目並べの盤面",
    motion,
    fitBoardSize = false,
  }: {
    motion?: BoardMotionContext | null;
    game: GomokuState | FourGomokuState;
    appearance?: string;
    rotation?: QuarterTurn;
    canPlay: boolean;
    onPlaceStone: (position: Position) => void;
    label?: string;
    legalMoves?: Position[];
    fitBoardSize?: boolean;
  } = $props();
  const columns = "ABCDEFGHIJKLMNO";
  const size = 15;
  const extent = 15.75;
  const start = 1.1;
  const end = size - 1 + start;
  const stars = [
    [3, 3],
    [11, 3],
    [7, 7],
    [3, 11],
    [11, 11],
  ] as const;
  const idPrefix = $props.id();
  const palette = $derived(getGomokuPalette(appearance) ?? gomokuPalettes.classic);
  let board: HTMLDivElement;
  boardMotion(
    () => board,
    () => ({
      context: motion,
      orientation: rotation,
      cells: game.board,
      destination: game.lastMove,
    }),
  );
  function original(x: number, y: number) {
    return boardPositionForDisplay({ x, y }, size, rotation);
  }
  const winning = $derived(
    new Set(
      ("winningLines" in game ? game.winningLines : game.result?.winningLines)
        ?.flat()
        .map((p) => `${p.x},${p.y}`),
    ),
  );
</script>

<div
  bind:this={board}
  role="group"
  aria-label={label}
  class={[
    "relative aspect-square overflow-hidden rounded-md shadow-md [grid-area:board]",
    fitBoardSize ? "w-[var(--board-size)] place-self-center" : "w-full",
  ]}
>
  <svg viewBox={`0 0 ${extent} ${extent}`} class="absolute inset-0 size-full" aria-hidden="true">
    <defs>
      {#each gomokuStoneColors as color}
        {@const { fill, highlight } = palette.stones[color]}
        {#if highlight}
          <radialGradient id={`${idPrefix}-${color}`} cx="30%" cy="25%">
            <stop stop-color={highlight} /><stop offset="1" stop-color={fill} />
          </radialGradient>
        {/if}
      {/each}
    </defs>
    <rect width={extent} height={extent} fill={palette.face} />
    {#each { length: size } as _, i}
      {@const point = i + start}
      {@const top = original(i, 0)}
      {@const left = original(0, i)}
      <g>
        <path
          d={`M ${start} ${point} H ${end} M ${point} ${start} V ${end}`}
          stroke={palette.lines}
          stroke-width="0.025"
        />
        <text x={point} y="0.43" text-anchor="middle" font-size="0.34" fill={palette.coordinates}>
          {rotation % 2 === 0 ? columns[top.x] : top.y + 1}
        </text>
        <text
          x="0.38"
          y={point + 0.12}
          text-anchor="middle"
          font-size="0.34"
          fill={palette.coordinates}
        >
          {rotation % 2 === 0 ? left.y + 1 : columns[left.x]}
        </text>
      </g>
    {/each}
    {#each stars as [x, y]}
      <circle cx={x + start} cy={y + start} r="0.08" fill={palette.lines} />
    {/each}
    {#each game.board as row, y}
      {#each row as color, x}
        {#if color}
          {@const latest = game.lastMove?.x === x && game.lastMove.y === y}
          {@const last = "lastMoves" in game ? game.lastMoves?.[color] : undefined}
          {@const position = boardPositionForDisplay(
            { x, y },
            size,
            ((4 - rotation) % 4) as QuarterTurn,
          )}
          {@const cx = position.x + start}
          {@const cy = position.y + start}
          {@const ink = color === "white" ? "#171717" : "#ffffff"}
          <g data-board-piece={`${x},${y}`} class="origin-center [transform-box:fill-box]">
            <GomokuStone
              {palette}
              {idPrefix}
              {color}
              {cx}
              {cy}
              winning={winning.has(`${x},${y}`)}
            />
            {#if latest || (last?.x === x && last.y === y)}
              <g data-last-move={`${columns[x]}${y + 1}`} data-latest={latest}>
                <circle
                  {cx}
                  {cy}
                  r="0.24"
                  fill="none"
                  stroke={ink}
                  stroke-width={latest ? "0.075" : "0.05"}
                />
                {#if latest}<circle {cx} {cy} r="0.08" fill={ink} />{/if}
              </g>
            {/if}
          </g>
        {/if}
      {/each}
    {/each}
  </svg>
  {#each { length: size * size } as _, i}
    {@const vx = i % size}
    {@const vy = Math.floor(i / size)}
    {@const { x, y } = original(vx, vy)}
    {@const cell = game.board[y]![x]}
    <button
      type="button"
      aria-label={`${columns[x]}${y + 1} ${cell ? colorNames[cell] : "空点"}`}
      disabled={!canPlay || cell !== null}
      onclick={() => onPlaceStone({ x, y })}
      class="absolute m-0 cursor-pointer touch-manipulation border-0 bg-transparent p-0 enabled:hover:bg-violet-500/20 focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-default"
      style:left={`${((vx + start - 0.5) / extent) * 100}%`}
      style:top={`${((vy + start - 0.5) / extent) * 100}%`}
      style:width={`${100 / extent}%`}
      style:height={`${100 / extent}%`}
    ></button>
  {/each}
</div>
