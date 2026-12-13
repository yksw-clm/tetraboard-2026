<script lang="ts">
  // ロゴ。今の実際の SVG（apps/web/public/assets/brand の mark と wordmark）をそのまま使う。
  // 文字は React の画面と同じく、Tetra と Board の 2 枚を墨と緑のマスクで重ねる。
  // 画像は CSS から読み、初回の JS に入れない。
  let {
    mark = true,
    markSize = 28,
    wordmarkHeight = 20,
  }: {
    /** マークを出す */
    mark?: boolean;
    markSize?: number;
    wordmarkHeight?: number;
  } = $props();
</script>

<span class="logo">
  {#if mark}
    <span class="mark" style:width="{markSize}px" style:height="{markSize}px" aria-hidden="true"
    ></span>
  {/if}
  <span class="wordmark" style:height="{wordmarkHeight}px" role="img" aria-label="TetraBoard">
    <span class="tetra" aria-hidden="true"></span>
    <span class="board" aria-hidden="true"></span>
  </span>
</span>

<style>
  .logo {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }
  .mark {
    flex: none;
    background: url("../assets/brand/tetraboard-mark.svg") center / contain no-repeat;
  }
  .wordmark {
    position: relative;
    display: inline-block;
    flex: none;
    aspect-ratio: 4850 / 800;
    forced-color-adjust: none;
    print-color-adjust: exact;
  }
  .tetra,
  .board {
    position: absolute;
    inset: 0;
    mask-repeat: no-repeat;
    mask-size: 100% 100%;
  }
  .tetra {
    background: #19251f;
    mask-image: url("../assets/brand/tetraboard-wordmark-tetra.svg");
  }
  .board {
    background: #278455;
    mask-image: url("../assets/brand/tetraboard-wordmark-board.svg");
  }
</style>
