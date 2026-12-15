<script lang="ts">
  import Button from "../ui/Button.svelte";
  import { useFullscreen } from "../../pageShell.ts";
  let { retry }: { retry?: () => Promise<void> } = $props();
  let pending = $state(false);
  async function retryRead() {
    if (!retry || pending) return;
    pending = true;
    try {
      await retry();
    } finally {
      pending = false;
    }
  }
  useFullscreen();
</script>

<main
  class="app-theme lobby-background box-content flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center text-sm text-ink leading-normal wrap-anywhere"
>
  {#if retry}
    <div class="flex flex-wrap items-center justify-center gap-3">
      <p role="alert">投稿を取得できませんでした。</p>
      <Button appearance="secondary" {pending} disabled={pending} onclick={retryRead}>再試行</Button>
    </div>
  {:else}
    <p role="alert">投稿が見つかりません。削除されたか、URL が間違っている可能性があります。</p>
  {/if}
  <Button href="/">総合ロビーへ</Button>
</main>
