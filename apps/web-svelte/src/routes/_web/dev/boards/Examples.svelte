<script lang="ts">
  import {
    shogiAppearanceIds,
    shogiAppearances,
    shogiSideNames,
  } from "@tetraboard/shogi-ui/presentation";
  import { rotatedShogiViewer } from "#lib/board/shogi/geometry.ts";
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
        {@const viewerSide = rotatedShogiViewer("south", rotation as 0 | 1 | 2 | 3)}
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
