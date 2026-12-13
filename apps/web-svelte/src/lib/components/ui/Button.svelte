<script lang="ts" module>
  import type { Snippet } from "svelte";
  import type { HTMLAnchorAttributes, HTMLButtonAttributes } from "svelte/elements";

  /**
   * - primary: 1 画面に 1 つの、いちばん押してほしい操作（緑）
   * - lime: 濃い緑（フェルト）の上の主ボタン
   * - outline: 2 番目の操作（白、枠つき）
   * - outline-dark: 濃い緑の上の白い枠のボタン
   * - danger: 投了・削除など。目立たせず赤い文字にする。押したら確認を出すのは使う側で行う
   */
  export type ButtonVariant = "primary" | "lime" | "outline" | "outline-dark" | "danger";
  /** 高さ lg 52px / md 44px / sm 40px */
  export type ButtonSize = "lg" | "md" | "sm";

  type Common = {
    variant?: ButtonVariant;
    size?: ButtonSize;
    /** 横幅いっぱいに広げる */
    block?: boolean;
    children: Snippet;
  };
  export type ButtonProps = Common &
    (
      | (Omit<HTMLButtonAttributes, "children"> & { href?: undefined })
      | (Omit<HTMLAnchorAttributes, "children"> & { href: string })
    );
</script>

<script lang="ts">
  let {
    variant = "primary",
    size = "md",
    block = false,
    children,
    class: className,
    ...rest
  }: ButtonProps = $props();

  const classes = $derived(["tb-press", "button", variant, size, { block }, className]);
</script>

{#if rest.href !== undefined}
  <a class={classes} {...rest as HTMLAnchorAttributes}>{@render children()}</a>
{:else}
  <button type="button" class={classes} {...rest as HTMLButtonAttributes}>
    {@render children()}
  </button>
{/if}

<style>
  .button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--tb-space-2);
    box-sizing: border-box;
    border: 0;
    border-radius: var(--tb-radius-pill);
    font-family: inherit;
    font-weight: 700;
    line-height: 1.2;
    text-decoration: none;
    white-space: nowrap;
    cursor: pointer;
  }
  .button:disabled,
  .button[aria-disabled="true"] {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .block {
    display: flex;
    width: 100%;
  }

  .lg {
    height: 52px;
    padding: 0 24px;
    font-size: 16px;
  }
  .md {
    height: 44px;
    padding: 0 20px;
    font-size: 14px;
  }
  .sm {
    height: 40px;
    padding: 0 16px;
    font-size: 13px;
  }

  .primary {
    background: var(--tb-color-primary);
    color: #fff;
  }
  .primary:hover {
    background: var(--tb-color-primary-hover);
    color: #fff;
  }
  .lime {
    background: var(--tb-color-lime);
    color: var(--tb-color-ink);
  }
  .lime:hover {
    background: var(--tb-color-lime-hover);
    color: var(--tb-color-ink);
  }
  /* 主ボタンの淡い光の輪。小さい sm には付けない */
  .primary:not(.sm) {
    box-shadow: var(--tb-ring-primary);
  }
  .lime:not(.sm) {
    box-shadow: var(--tb-ring-lime);
  }

  .outline,
  .danger {
    background: var(--tb-color-surface);
    color: var(--tb-color-ink);
    box-shadow: var(--tb-shadow-outline);
  }
  .outline:hover,
  .danger:hover {
    box-shadow: var(--tb-shadow-outline-hover);
    color: var(--tb-color-ink);
  }
  .danger,
  .danger:hover {
    color: var(--tb-color-danger);
  }

  .outline-dark {
    background: rgb(255 255 255 / 6%);
    color: #fff;
    box-shadow: inset 0 0 0 1.5px rgb(255 255 255 / 35%);
  }
  .outline-dark:hover {
    box-shadow: inset 0 0 0 1.5px rgb(255 255 255 / 60%);
    color: #fff;
  }
</style>
