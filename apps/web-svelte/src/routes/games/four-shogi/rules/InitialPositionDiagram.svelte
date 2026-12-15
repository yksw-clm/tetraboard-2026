<script lang="ts">
  import DiagramBoard from "./DiagramBoard.svelte";
  import DiagramPiece, { type PieceKind } from "./DiagramPiece.svelte";

  const names = { king: "王", rook: "飛車", silver: "銀", gold: "金", pawn: "歩" };
  const south: [number, number, PieceKind][] = [
    [4, 6, "pawn"],
    [3, 7, "pawn"], [4, 7, "rook"], [5, 7, "pawn"],
    [2, 8, "silver"], [3, 8, "gold"], [4, 8, "king"], [5, 8, "gold"], [6, 8, "silver"],
  ];
  const sides = [
    { side: "south", label: "南", direction: "up" },
    { side: "west", label: "西", direction: "right" },
    { side: "north", label: "北", direction: "down" },
    { side: "east", label: "東", direction: "left" },
  ] as const;

  // 盤上の表示と読み上げで同じ配置を使い、段、筋の順に読みます。
  const placements = sides.map((side, turns) => ({
    ...side,
    pieces: south.map(([x, y, kind]) => {
      for (let i = 0; i < turns; i++) [x, y] = [8 - y, x];
      return { x, y, kind, text: `${9 - x}${"一二三四五六七八九"[y]}に${names[kind]}` };
    }).sort((a, b) => a.y - b.y || a.x - b.x),
  }));
  const board = new Map(placements.flatMap(({ side, direction, pieces }) =>
    pieces.map(({ x, y, kind }) => [y * 9 + x, { side, direction, kind }] as const),
  ));
</script>

<div>
  <div
    role="img"
    aria-label="9×9の初期配置。下が南、左が西、上が北、右が東。各陣営の駒9枚は盤の中央を向きます。"
    class="mx-auto grid w-full max-w-[348px] grid-cols-[1.5rem_minmax(0,1fr)_1.5rem] items-center text-center text-sm font-bold"
  >
    <span class="col-start-2 row-start-1 pb-1">北</span>
    <span class="col-start-1 row-start-2">西</span>
    <DiagramBoard size={9} priority="high" class="col-start-2 row-start-2">
      {#snippet cell(x, y)}
        {@const piece = board.get(y * 9 + x)}
        {#if piece}
          <div data-square={`${x},${y}`} data-side={piece.side} data-piece={piece.kind} class="grid size-full place-items-center">
            <DiagramPiece kind={piece.kind} direction={piece.direction} />
          </div>
        {/if}
      {/snippet}
    </DiagramBoard>
    <span class="col-start-3 row-start-2">東</span>
    <span class="col-start-2 row-start-3 pt-1">南</span>
  </div>
  <dl class="sr-only" aria-label="初期配置の駒と位置">
    {#each placements as { label, pieces }}
      <div>
        <dt>{label}</dt>
        <dd>{pieces.map((piece) => piece.text).join("、")}</dd>
      </div>
    {/each}
  </dl>
</div>
