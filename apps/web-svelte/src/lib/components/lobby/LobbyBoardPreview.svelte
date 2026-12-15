<script lang="ts">
  import type { GameId } from "@tetraboard/protocol/games";
  import { gameDefinition } from "#lib/games.ts";

  let {
    game,
    compact = false,
    class: className,
  }: {
    game: GameId;
    compact?: boolean;
    class?: string;
  } = $props();
  const board = $derived(gameDefinition(game));
  const styles = {
    reversi: "rounded-lg shadow-[4px_7px_12px_#32694a22] -rotate-7",
    shogi: "shadow-[4px_7px_12px_#71531c22] -rotate-7",
    gomoku: "rounded-md shadow-md -rotate-6",
  };
</script>

<img
  aria-hidden="true"
  data-testid="lobby-board-preview"
  src={board.src}
  alt=""
  width={board.width}
  height={board.height}
  decoding="async"
  draggable="false"
  class={[
    "block h-auto shrink-0 pointer-events-none select-none",
    compact ? "w-16" : "w-[88px] [@media(max-width:767px)]:w-[56px]",
    styles[board.style],
    className,
  ]}
/>
