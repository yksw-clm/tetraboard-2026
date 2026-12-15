<script lang="ts">
  import { onMount, type Snippet } from "svelte";
  import type { AppTheme } from "../appTheme.ts";
  import { browserSettings } from "../client/browserSettings.ts";
  import Modal from "./ui/Modal.svelte";
  import Switch from "./ui/Switch.svelte";
  let {
    theme,
    onclose,
    children,
    showStampSetting = true,
    showAppearance = false,
  }: {
    theme: AppTheme;
    onclose: () => void;
    children?: Snippet;
    showStampSetting?: boolean;
    showAppearance?: boolean;
  } = $props();
  let state = $state(browserSettings.getSnapshot());
  onMount(() => browserSettings.subscribe(() => (state = browserSettings.getSnapshot())));
  const fields = [
    ["soundEnabled", "効果音"],
    ["stampsVisible", "カード上のスタンプ表示"],
    ["boardAnimationsEnabled", "着手アニメーション"],
  ] as const;
</script>

<Modal open compact {theme} title="表示・サウンド設定" {onclose}>
  <div class="divide-y divide-line">
    {#each fields as [key, label]}
      {#if showStampSetting || key !== "stampsVisible"}
        <Switch
          {label}
          bind:checked={() => state[key], (value) => browserSettings.update({ [key]: value })}
        />
      {/if}
    {/each}
  </div>
  {@render children?.()}
  <p class="mt-4 text-xs leading-relaxed text-muted">
    {showAppearance
      ? "効果音・スタンプ表示・着手アニメーションは、このブラウザで共通の設定です。盤の外観は、このブラウザにアカウントごとに保存します。"
      : "このブラウザで共通の設定です。"}
  </p>
  <p class="mt-2 text-xs leading-relaxed text-muted">
    音が出ない場合は、画面を操作し、端末の音量・消音設定を確認してください。
  </p>
  {#if state.storageError}<p role="status" class="mt-2 text-xs text-muted">
      この画面では反映されていますが、次回の読み込み後は保持されない場合があります。
    </p>{/if}
</Modal>
