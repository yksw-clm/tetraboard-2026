<script lang="ts">
  import type { Snippet } from "svelte";
  import IconButton from "./IconButton.svelte";

  // 下から出るシート（チャット・結果・友達を呼ぶ・設定）と、真ん中のダイアログ（投了・引き継ぎ・退室の確認）。
  // <dialog> の showModal を使い、Esc と背景のクリックで閉じる。
  let {
    open = $bindable(false),
    title,
    placement = "dialog",
    onclose,
    children,
    actions,
  }: {
    open?: boolean;
    title: string;
    /** sheet: 下から出るシート、dialog: 真ん中のダイアログ */
    placement?: "sheet" | "dialog";
    onclose?: () => void;
    children: Snippet;
    /** 下に並べるボタン */
    actions?: Snippet;
  } = $props();

  let dialog: HTMLDialogElement | undefined = $state();
  const titleId = $props.id();

  $effect(() => {
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  });

  function handleClose() {
    open = false;
    onclose?.();
  }

  function onclick(event: MouseEvent) {
    // 背景（dialog 自身）を押したときだけ閉じる
    if (event.target === dialog) dialog.close();
  }
</script>

<dialog
  bind:this={dialog}
  class={["modal", placement]}
  aria-labelledby={titleId}
  onclose={handleClose}
  {onclick}
>
  <div class="content">
    <div class="head">
      <h2 id={titleId}>{title}</h2>
      <IconButton icon="close" label="閉じる" tone="plain" onclick={() => dialog?.close()} />
    </div>
    {@render children()}
    {#if actions}
      <div class="actions">{@render actions()}</div>
    {/if}
  </div>
</dialog>

<style>
  .modal {
    box-sizing: border-box;
    padding: 0;
    border: 0;
    background: var(--tb-color-surface);
    color: var(--tb-color-ink);
  }
  .modal::backdrop {
    background: var(--tb-color-scrim);
  }
  .dialog {
    width: min(400px, calc(100vw - 2 * var(--tb-gutter)));
    border-radius: var(--tb-radius-card);
  }
  .sheet {
    width: 100%;
    max-width: 640px;
    max-height: 85dvh;
    margin: auto auto 0;
    border-radius: 20px 20px 0 0;
  }
  .content {
    display: flex;
    flex-direction: column;
    gap: var(--tb-space-3);
    padding: var(--tb-space-4) var(--tb-space-4) calc(var(--tb-space-4) + env(safe-area-inset-bottom));
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin: -6px -10px -6px 0;
  }
  h2 {
    margin: 0;
    font-size: 16px;
    font-weight: 900;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--tb-space-2);
  }
</style>
