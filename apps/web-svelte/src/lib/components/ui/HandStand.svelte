<script lang="ts" module>
  export type HandStandSlot = {
    /** 駒の画像の URL */
    src: string;
    /** 駒の名前（歩・銀など） */
    label: string;
    count: number;
  } | null;
</script>

<script lang="ts">
  import boardWood from "#lib/assets/shogi/board-wood.webp";

  // 持ち駒台の枠（持ち駒のあるゲームだけ）。盤と同じ木目。
  // 駒 4 種類ぶんの場所を、その人から見て左から並べる。持っていない駒の場所は null で空ける。
  // 横（南・北）は PC 240×64、compact（スマホ）は 180×46。縦（東・西）は 64×200。
  let {
    slots,
    orientation = "horizontal",
    rotation = 0,
    compact = false,
    label,
  }: {
    slots: readonly HandStandSlot[];
    orientation?: "horizontal" | "vertical";
    /** 駒の向き（度）。その人の向きに合わせる */
    rotation?: number;
    compact?: boolean;
    /** 読み上げる名前（「てとらの持ち駒」など） */
    label: string;
  } = $props();
</script>

<div
  class={["hand-stand", orientation, { compact }]}
  style:background-image="url({boardWood})"
  role="group"
  aria-label={label}
>
  {#each slots as slot, index (index)}
    <div class="slot">
      {#if slot}
        <img
          src={slot.src}
          alt="{slot.label}{slot.count}枚"
          style:transform={rotation ? `rotate(${rotation}deg)` : undefined}
        />
        <span class="count" aria-hidden="true">{slot.count}</span>
      {/if}
    </div>
  {/each}
</div>

<style>
  .hand-stand {
    display: flex;
    gap: 2px;
    box-sizing: border-box;
    padding: 4px;
    border-radius: var(--tb-radius-filter);
    background-position: center;
    background-size: cover;
    box-shadow: inset 0 0 0 1.5px rgb(59 38 12 / 35%);
  }
  .horizontal {
    width: 240px;
    height: 64px;
  }
  .horizontal.compact {
    width: 180px;
    height: 46px;
  }
  /* 縦は、その人から見て左が下になる */
  .vertical {
    flex-direction: column-reverse;
    width: 64px;
    height: 200px;
  }
  .slot {
    position: relative;
    display: flex;
    flex: 1;
    align-items: center;
    justify-content: center;
    min-width: 0;
    min-height: 0;
  }
  img {
    display: block;
    width: 44px;
    max-width: 100%;
    max-height: 100%;
    aspect-ratio: 140 / 148;
    object-fit: contain;
  }
  .vertical img {
    width: 40px;
  }
  .compact img {
    width: 32px;
  }
  .count {
    position: absolute;
    right: 2px;
    bottom: 2px;
    padding: 0 5px;
    border-radius: var(--tb-radius-pill);
    background: var(--tb-color-ink);
    color: #fff;
    font-size: 10px;
    font-weight: 700;
    line-height: 1.5;
  }
</style>
