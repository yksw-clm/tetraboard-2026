<script lang="ts">
  import DiagramBoard from "./DiagramBoard.svelte";
  import DiagramPiece, { type PieceKind } from "./DiagramPiece.svelte";

  const cellSize = 32;
  const diagonals = [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ] as const;
  const orthogonals = [
    [0, -1],
    [-1, 0],
    [1, 0],
    [0, 1],
  ] as const;
  const moves: {
    name: string;
    kind: PieceKind;
    description: string;
    steps: ReadonlyArray<readonly [number, number]>;
    slides?: boolean;
    promoted?: boolean;
  }[] = [
    {
      name: "王",
      kind: "king",
      description: "縦・横・斜めに1マス",
      steps: [...orthogonals, ...diagonals],
    },
    { name: "飛車", kind: "rook", description: "縦・横に進めるだけ", steps: [], slides: true },
    {
      name: "龍",
      kind: "rook",
      promoted: true,
      description: "縦・横に進めるだけ、斜めに1マス",
      steps: diagonals,
      slides: true,
    },
    {
      name: "金",
      kind: "gold",
      description: "前・後ろ・左右・斜め前に1マス",
      steps: [...orthogonals, [-1, -1], [1, -1]],
    },
    {
      name: "銀",
      kind: "silver",
      description: "前・斜め前・斜め後ろに1マス",
      steps: [[0, -1], ...diagonals],
    },
    { name: "歩", kind: "pawn", description: "前に1マス", steps: [[0, -1]] },
  ];
</script>

<div class="grid grid-cols-2 gap-3 sm:grid-cols-3">
  {#each moves as { name, kind, promoted, description, steps, slides } (name)}
    <figure class="m-0 rounded-lg border border-solid border-lobby-footer-line bg-white px-2 py-3 text-center">
      <figcaption class="mb-2 font-bold">{name}</figcaption>
      <div role="img" aria-label={`${name}は${description}移動できます。`} class="mx-auto w-full max-w-36">
        <DiagramBoard size={5}>
          {#snippet cell(x, y)}
            {#if x === 2 && y === 2}
              <DiagramPiece {kind} {promoted} />
            {/if}
          {/snippet}
          {#snippet overlay()}
            <svg aria-hidden="true" viewBox="0 0 160 160" class="pointer-events-none absolute inset-0 z-[3] size-full">
              <g transform="translate(80 80)" fill="#285f4b" stroke="#285f4b">
                {#each steps as [dx, dy]}
                  <circle cx={dx * cellSize} cy={dy * cellSize} r="5" />
                {/each}
                {#if slides}
                  {#each [0, 90, 180, 270] as angle}
                    <path transform={`rotate(${angle})`} d="M0 -17V-70m-6 7 6-7 6 7"
                      fill="none" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
                  {/each}
                {/if}
              </g>
            </svg>
          {/snippet}
        </DiagramBoard>
      </div>
    </figure>
  {/each}
</div>
