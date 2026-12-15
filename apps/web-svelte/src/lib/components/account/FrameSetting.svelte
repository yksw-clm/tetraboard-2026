<script lang="ts">
  import { onDestroy } from "svelte";
  import type { SupporterAvatarFrame } from "@tetraboard/protocol";
  import { ownFrame, savingFrameViewer } from "../../client/headerData.ts";
  import { loadSession } from "../../client/session.svelte.ts";
  import Switch from "../ui/Switch.svelte";
  let { viewer }: { viewer: string } = $props();
  const controller = new AbortController();
  const saving = $derived($savingFrameViewer === viewer);
  onDestroy(() => {
    controller.abort();
    if (saving) savingFrameViewer.set(undefined);
  });
  let message = $state("");
  async function save(enabled: boolean) {
    if (saving || $ownFrame?.viewerRef !== viewer) return;
    savingFrameViewer.set(viewer);
    message = "";
    try {
      const response = await fetch("/api/account/supporter/avatar-frame", {
        method: "POST",
        cache: "no-store",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled, viewerRef: viewer }),
      });
      if (!response.ok) throw new Error();
      const result: SupporterAvatarFrame = await response.json();
      if (controller.signal.aborted) return;
      if (result.viewerRef !== viewer) {
        void loadSession(fetch, true);
        return;
      }
      ownFrame.set(result);
      message = result.enabled
        ? "金色の枠を表示しています。ほかの人にも見えます。"
        : "金色の枠を表示していません。";
    } catch {
      message = "設定を保存できませんでした。";
    } finally {
      if (!controller.signal.aborted) savingFrameViewer.set(undefined);
    }
  }
</script>

{#if $ownFrame?.available && $ownFrame.viewerRef === viewer}
  <div class="flex w-full min-w-0 max-w-[560px] flex-col gap-2">
    <Switch
      label="Premium枠をつける"
      disabled={saving}
      bind:checked={() => !!$ownFrame?.enabled, save}
      description="オンの間は、ログインしていない人を含め、対局や棋譜、チャット、掲示板、大会、ランキング、公開プロフィールなどのアイコンに金色の枠が付き、サポーターであることが分かります。"
    >
      <span
        aria-hidden="true"
        class="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900"
      >
        Premium
      </span>
    </Switch>
    {#if message}<p class="text-sm" role="status">{message}</p>{/if}
  </div>
{/if}
