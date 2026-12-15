<script lang="ts">
  import { tournamentRules } from "@tetraboard/protocol";
  import type { AppTheme } from "#lib/appTheme.ts";
  import Modal from "../ui/Modal.svelte";
  import Button from "../ui/Button.svelte";
  let {
    theme,
    message,
    unavailable,
    enter,
  }: { theme: AppTheme; message?: string; unavailable: boolean; enter: () => void } = $props();
  const readyAt = performance.now() + tournamentRules.entryDelayMs;
  $effect(() => {
    if (unavailable) return;
    const timer = setTimeout(enter, Math.max(0, readyAt - performance.now()));
    return () => clearTimeout(timer);
  });
</script>

<Modal open compact title="対戦相手が集まりました" {theme} dismissible={false}>
  <p class="text-sm text-muted">5秒後に自動で入室します。</p>
  {#if message}<p role="alert" class="mt-3 text-sm text-danger">{message}</p>{/if}
  <Button class="mt-5 w-full" disabled={unavailable} onclick={enter}>入室する</Button>
</Modal>
