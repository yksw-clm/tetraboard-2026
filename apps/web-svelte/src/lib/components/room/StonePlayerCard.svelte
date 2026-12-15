<script lang="ts">
  import { useBoardAppearance } from "./boardAppearance.svelte.ts";
  import type { ComponentProps } from "svelte";
  import type { Color, FourReversiState } from "@tetraboard/four-reversi";
  import type { FourGomokuState } from "@tetraboard/four-gomoku";
  import type { GomokuState } from "@tetraboard/gomoku";
  import type { ReversiState } from "@tetraboard/reversi";
  import type { FourReversiMatchDetail } from "@tetraboard/protocol";
  import PlayerCardView from "./PlayerCardView.svelte";
  import StoneCount from "./StoneCount.svelte";
  import { replayPlayerDetails, standingReasons } from "./presentation.ts";
  let {
    color,
    state,
    eliminations = [],
    ...props
  }: Omit<ComponentProps<typeof PlayerCardView>, "score" | "rank"> & {
    color: Color;
    state: FourReversiState | ReversiState | GomokuState | FourGomokuState;
    eliminations?: FourReversiMatchDetail["eliminations"];
  } = $props();
  const details = $derived.by(() => {
    if ("mode" in state && !("standings" in state))
      return replayPlayerDetails(state, color, eliminations);
    const standing = "standings" in state ? state.standings.find((s) => s.color === color) : null;
    return {
      count: state.board.flat().filter((cell) => cell === color).length,
      rank: standing
        ? {
            rank: standing.rank,
            label: standing.rank + "位（" + standingReasons[standing.reason] + "）",
          }
        : null,
    };
  });
  const appearance = useBoardAppearance();
</script>

<PlayerCardView {...props} rank={details.rank}>
  {#snippet score()}<StoneCount
      reversiAppearance={props.game.endsWith("reversi") ? appearance?.reversi : undefined}
      {color}
      count={details.count}
    />{/snippet}
</PlayerCardView>
