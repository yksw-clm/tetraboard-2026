<script lang="ts">
  import type { HTMLButtonAttributes } from "svelte/elements";
  import Icon, { type IconName } from "./Icon.svelte";

  // アイコンだけのボタン（退室・共有・その他・スタンプ・チャット）。押せる広さは 44px。
  let {
    icon,
    label,
    count,
    tone = "surface",
    class: className,
    ...rest
  }: Omit<HTMLButtonAttributes, "children"> & {
    icon: IconName;
    /** 読み上げる名前。新着の数は自動で足す */
    label: string;
    /** 新着の数。0 か未指定なら出さない */
    count?: number;
    /** surface: 白い丸、plain: 地なし（ヘッダーなど） */
    tone?: "surface" | "plain";
  } = $props();

  const accessibleName = $derived(count ? `${label}（新着${count}件）` : label);
</script>

<button
  type="button"
  class={["tb-press", "icon-button", tone, { star: icon === "star" }, className]}
  aria-label={accessibleName}
  {...rest}
>
  <Icon name={icon} size={icon === "star" ? 20 : 22} />
  {#if count}
    <span class="count" aria-hidden="true">{count > 99 ? "99+" : count}</span>
  {/if}
</button>

<style>
  .icon-button {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    flex: none;
    padding: 0;
    border: 0;
    border-radius: var(--tb-radius-pill);
    color: var(--tb-color-ink);
    cursor: pointer;
  }
  .surface {
    background: var(--tb-color-surface);
  }
  .plain {
    background: transparent;
  }
  .star {
    color: var(--tb-color-gold);
  }
  .count {
    position: absolute;
    top: 6px;
    right: 5px;
    min-width: 16px;
    height: 16px;
    box-sizing: border-box;
    padding: 0 4px;
    border-radius: var(--tb-radius-pill);
    background: var(--tb-color-alert);
    color: #fff;
    font-size: 10px;
    font-weight: 700;
    line-height: 16px;
  }
</style>
