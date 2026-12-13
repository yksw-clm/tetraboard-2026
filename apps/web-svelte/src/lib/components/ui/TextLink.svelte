<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAnchorAttributes } from "svelte/elements";

  // 文字のリンク（すべて見る・くわしく・一覧へ）。緑の太字、下線なし。danger は削除などの赤い文字。
  let {
    tone = "default",
    children,
    class: className,
    ...rest
  }: Omit<HTMLAnchorAttributes, "children"> & {
    href: string;
    tone?: "default" | "danger";
    children: Snippet;
  } = $props();
</script>

<a class={["text-link", tone, className]} {...rest}>{@render children()}</a>

<style>
  .text-link {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    font-size: 14px;
    font-weight: 700;
    text-decoration: none;
  }
  .default,
  .default:hover {
    color: var(--tb-color-selected-ink);
  }
  .default:hover {
    text-decoration: underline;
  }
  .danger,
  .danger:hover {
    font-size: 13px;
    color: var(--tb-color-danger);
  }
</style>
