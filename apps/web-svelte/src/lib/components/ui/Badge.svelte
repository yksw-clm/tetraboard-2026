<script lang="ts" module>
  /**
   * 印の種類。色だけでなく文字で意味を伝える。
   * - success: 手番・準備OK・運営（薄い緑）
   * - warning: 秒読み（薄い赤）
   * - neutral: 準備中・人数（灰）
   * - hot: いま人気（赤い塗り）
   * - recommend: おすすめ（緑の塗り）
   * - new: NEW（赤い文字だけ）
   * - open: 受付中（緑の点つき）
   * - live: 開催中（ライムの地に赤い点）
   * - award: 大会優勝などの実績（金）
   */
  export type BadgeTone =
    | "success"
    | "warning"
    | "neutral"
    | "hot"
    | "recommend"
    | "new"
    | "open"
    | "live"
    | "award";
</script>

<script lang="ts">
  import type { Snippet } from "svelte";
  import Icon from "./Icon.svelte";

  let { tone = "neutral", children }: { tone?: BadgeTone; children: Snippet } = $props();
</script>

<span class={["badge", tone]}>
  {#if tone === "open" || tone === "live"}
    <span class="dot" aria-hidden="true"></span>
  {:else if tone === "award"}
    <Icon name="trophy" size={16} strokeWidth={2.2} />
  {/if}
  {@render children()}
</span>

<style>
  .badge {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex: none;
    padding: 1px 9px;
    border-radius: var(--tb-radius-pill);
    font-size: 11px;
    font-weight: 700;
    line-height: 1.6;
    white-space: nowrap;
  }
  .success {
    background: var(--tb-color-selected-bg);
    color: var(--tb-color-selected-ink);
  }
  .warning {
    background: var(--tb-color-danger-bg);
    color: var(--tb-color-danger);
  }
  .neutral {
    background: var(--tb-color-bg);
    color: var(--tb-color-ink-muted);
  }
  .hot,
  .recommend {
    padding: 2px 10px;
    font-size: 12px;
    color: #fff;
  }
  .hot {
    background: var(--tb-color-alert);
  }
  .recommend {
    background: var(--tb-color-primary);
  }
  .new {
    padding: 0;
    font-size: 12px;
    color: var(--tb-color-danger);
  }
  .open,
  .live {
    padding: 3px 12px;
    font-size: 13px;
  }
  .open {
    background: var(--tb-color-selected-bg);
    color: var(--tb-color-selected-ink);
  }
  .live {
    background: var(--tb-color-lime);
    color: var(--tb-color-ink);
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: var(--tb-radius-pill);
    background: var(--tb-color-primary);
  }
  .live .dot {
    background: var(--tb-color-alert);
  }
  .award {
    height: 30px;
    box-sizing: border-box;
    padding: 0 12px;
    background: var(--tb-color-award-bg);
    color: var(--tb-color-award-ink);
    font-size: 13px;
  }
  .award :global(svg) {
    color: var(--tb-color-award-icon);
  }
</style>
