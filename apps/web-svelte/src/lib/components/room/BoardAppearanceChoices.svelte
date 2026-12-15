<script lang="ts">
  import { shogiAppearances, shogiAppearanceIds } from "@tetraboard/shogi-ui/presentation";
  import boardWood from "@tetraboard/shogi-ui/assets/board-wood.webp";
  import classic from "@tetraboard/shogi-ui/assets/up/up_pawn.png";
  import futamoji from "@tetraboard/shogi-ui/assets/sets/futamoji/black_pawn.png";
  import dark from "@tetraboard/shogi-ui/assets/sets/dark/black_pawn.png";
  import {
    gomokuAppearanceIds,
    gomokuPalettes,
    gomokuStoneColors,
  } from "#lib/board/gomoku/palettes.ts";
  import GomokuStone from "#lib/board/gomoku/GomokuStone.svelte";
  import Stone from "#lib/board/reversi/Stone.svelte";
  import { reversiAppearanceLabels } from "#lib/board/reversi/appearance.ts";
  import type { provideBoardAppearance } from "./boardAppearance.svelte.ts";

  let { appearance }: { appearance: ReturnType<typeof provideBoardAppearance> } = $props();
  const id = $props.id();
  const pawns = { classic, futamoji, dark };
  const headings = {
    shogi: "将棋の盤と駒",
    reversi: "リバーシの盤と石",
    gomoku: "五目並べの盤と石",
  };
  const options = {
    shogi: shogiAppearanceIds.map((value) => ({
      family: "shogi" as const,
      value,
      label: shogiAppearances[value].label,
    })),
    reversi: Object.entries(reversiAppearanceLabels).map(([value, label]) => ({
      family: "reversi" as const,
      value,
      label,
    })),
    gomoku: gomokuAppearanceIds.map((value) => ({
      family: "gomoku" as const,
      value,
      label: gomokuPalettes[value].label,
    })),
  };
</script>

<div
  role="radiogroup"
  aria-labelledby={id}
  class="mt-3 @container flex flex-col gap-2 border-t border-solid border-line pt-3"
>
  <span {id} class="text-sm font-[650] text-ink">{headings[appearance.family]}</span>
  <div class="grid grid-cols-3 gap-0.5">
    {#each options[appearance.family] as option}
      <label
        class="inline-flex min-w-0 w-full flex-col items-center gap-1 rounded-control py-1 text-sm font-medium has-checked:bg-accent/8 cursor-pointer"
      >
        <span aria-hidden="true" class="size-12 overflow-hidden rounded-md">
          {#if option.family === "shogi"}
            {@const palette = shogiAppearances[option.value]}
            <span
              class="grid size-full place-items-center rounded-[inherit] border border-solid bg-cover"
              style:background-color={palette.face}
              style:border-color={palette.lines}
              style:background-image={option.value === "classic"
                ? 'url("' + boardWood + '")'
                : undefined}
            >
              <img class="w-6 aspect-[140/148] object-contain" src={pawns[option.value]} alt="" />
            </span>
          {:else if option.family === "reversi"}
            <span
              class="reversi-board grid size-full grid-cols-2 grid-rows-2 rounded-[inherit] border border-solid border-[#175c3d] bg-[#238657]"
              data-reversi-appearance={option.value}
            >
              {#each ["white", "black", "red", "blue"] as const as color}
                <span
                  class="reversi-square grid place-items-center border-solid border-[#185c407a] odd:border-r nth-[-n+2]:border-b"
                >
                  <Stone {color} className="size-4" />
                </span>
              {/each}
            </span>
          {:else}
            {@const palette = gomokuPalettes[option.value]}
            {@const prefix = id + option.value}
            <svg viewBox="5.6 5.6 5 5" class="size-full">
              <rect width="16" height="16" fill={palette.face} />
              {#each [6.1, 7.1, 8.1, 9.1, 10.1] as line}
                <path
                  d={`M0 ${line}H16 M${line} 0V16`}
                  stroke={palette.lines}
                  stroke-width="0.025"
                />
              {/each}
              {#each gomokuStoneColors as color, i}
                {@const stone = palette.stones[color]}
                {#if stone.highlight}
                  <radialGradient id={prefix + "-" + color} cx="30%" cy="25%">
                    <stop stop-color={stone.highlight} /><stop offset="1" stop-color={stone.fill} />
                  </radialGradient>
                {/if}
                <GomokuStone
                  {palette}
                  idPrefix={prefix}
                  {color}
                  cx={7.1 + 2 * (i % 2)}
                  cy={i < 2 ? 7.1 : 9.1}
                />
              {/each}
            </svg>
          {/if}
        </span>
        <span
          class="flex flex-col items-center gap-0.5 whitespace-nowrap text-[0.65625rem] @min-[16rem]:text-[0.71875rem] @min-[18.75rem]:flex-row @min-[19.5rem]:text-xs"
        >
          <input
            type="radio"
            name={id}
            aria-label={option.label}
            class="accent-brand"
            value={option.value}
            checked={appearance.selected === option.value}
            onchange={() => appearance.select(option.value)}
          />
          {option.label}
        </span>
      </label>
    {/each}
  </div>
</div>
