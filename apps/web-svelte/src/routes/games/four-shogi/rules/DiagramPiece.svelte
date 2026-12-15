<script module lang="ts">
  import king from "#lib/assets/shogi/up_king2.png";
  import gold from "#lib/assets/shogi/up_gold.png";
  import silver from "#lib/assets/shogi/up_silver.png";
  import pawn from "#lib/assets/shogi/up_pawn.png";
  import rook from "#lib/assets/shogi/up_rook.png";
  import dragon from "#lib/assets/shogi/up_prom_rook.png";
  import downKing from "#lib/assets/shogi/down_king2.png";
  import downGold from "#lib/assets/shogi/down_gold.png";
  import downSilver from "#lib/assets/shogi/down_silver.png";
  import downPawn from "#lib/assets/shogi/down_pawn.png";
  import downRook from "#lib/assets/shogi/down_rook.png";

  const up = { king, gold, silver, pawn, rook };
  const down = { king: downKing, gold: downGold, silver: downSilver, pawn: downPawn, rook: downRook };
  export type PieceKind = keyof typeof up;
</script>

<script lang="ts">
  let { kind, promoted = false, direction = "up" }: {
    kind: PieceKind;
    promoted?: boolean;
    direction?: "up" | "right" | "down" | "left";
  } = $props();
</script>

<img
  src={promoted ? dragon : direction === "down" ? down[kind] : up[kind]}
  alt=""
  draggable="false"
  aria-hidden="true"
  data-testid="shogi-piece"
  data-piece-direction={direction}
  fetchpriority="low"
  class={[
    "block w-[var(--shogi-piece-width)] max-w-none aspect-[140/148] object-contain select-none pointer-events-none",
    direction === "right" && "rotate-90",
    direction === "left" && "-rotate-90",
  ]}
/>
