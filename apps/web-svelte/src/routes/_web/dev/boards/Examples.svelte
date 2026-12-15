<script lang="ts">
  import {
    shogiAppearanceIds,
    shogiAppearances,
    shogiSideNames,
  } from "@tetraboard/shogi-ui/presentation";
  import { rotatedShogiViewer, type QuarterTurn } from "#lib/board/rotation.ts";
  import ReversiExample from "./ReversiExample.svelte";
  import GomokuExample from "./GomokuExample.svelte";
  import { reversiAppearanceLabels } from "#lib/board/reversi/appearance.ts";
  import { gomokuAppearanceIds, gomokuPalettes } from "#lib/board/gomoku/palettes.ts";
  import Example from "./Example.svelte";
</script>

<p>手番の駒をクリックまたはドラッグして、両方の盤で着手できます。</p>
<div class="grid gap-6 pb-8 md:grid-cols-2">
  {#each [true, false] as standard}
    <section class="grid min-w-0 content-start gap-4">
      <h2>{standard ? "将棋" : "四人将棋"}</h2>
      <Example {standard} title="初期配置" />
      <Example {standard} title="駒の選択と合法手" scene="selected" />
      <Example {standard} title="成りの選択" scene="promotion" />
      <Example {standard} title="持ち駒" scene="hand" />
      {#each [0, 1, 2, 3] as rotation}
        {@const viewerSide = rotatedShogiViewer("south", rotation as QuarterTurn)}
        {#if !standard || rotation % 2 === 0}
          <Example
            {standard}
            {viewerSide}
            title={`${rotation * 90}°（${standard ? (viewerSide === "south" ? "先手" : "後手") : shogiSideNames[viewerSide]}が手前）`}
          />
        {/if}
      {/each}
      {#each shogiAppearanceIds as selected}
        <Example {standard} {selected} title={shogiAppearances[selected].label} />
      {/each}
    </section>
  {/each}
</div>

<p>リバーシは合法手の印、五目並べは空いている交点を押すと石を置けます。</p>
<div class="grid gap-6 pb-8 md:grid-cols-2">
  {#each [false, true] as four}
    <section class="grid min-w-0 content-start gap-4">
      <h2>{four ? "四人リバーシ" : "リバーシ"}</h2>
      <ReversiExample {four} initial title="初期配置と合法手" />
      {#each [0, 1, 2, 3] as rotation}
        {#if four || rotation % 2 === 0}
          <ReversiExample
            {four}
            rotation={rotation as QuarterTurn}
            title={`直前の手と合法手（${rotation * 90}°）`}
          />
        {/if}
      {/each}
      {#each Object.keys(reversiAppearanceLabels) as key}
        {@const appearance = key as keyof typeof reversiAppearanceLabels}
        <ReversiExample {four} {appearance} title={reversiAppearanceLabels[appearance]} />
      {/each}
    </section>
  {/each}
  {#each [false, true] as four}
    <section class="grid min-w-0 content-start gap-4">
      <h2>{four ? "四人五目並べ" : "五目並べ"}</h2>
      <GomokuExample {four} initial title="初期配置" />
      {#each [0, 1, 2, 3] as rotation}
        {#if four || rotation % 2 === 0}
          <GomokuExample
            {four}
            rotation={rotation as QuarterTurn}
            title={`直前の手（${rotation * 90}°）`}
          />
        {/if}
      {/each}
      {#each gomokuAppearanceIds as appearance}
        <GomokuExample {four} {appearance} title={gomokuPalettes[appearance].label} />
      {/each}
    </section>
  {/each}
</div>
