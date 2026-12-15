<script lang="ts">
  import { onDestroy } from "svelte";
  import {
    supporterBadgeConsentVersion,
    supporterBadgeConsentText,
    supporterBadgeVisibilityLabel,
    supporterBadgeVisibilityPath,
    supporterBadgeVisibilitySchema,
    type SupporterBadgeVisibility,
  } from "@tetraboard/protocol";
  import { watch } from "../players/publicDecorations.ts";
  import Button from "../ui/Button.svelte";
  let { viewer, badge = $bindable() }: { viewer: string; badge: SupporterBadgeVisibility | null } =
    $props();
  const url = "/api" + supporterBadgeVisibilityPath;
  let revision = $state(0);
  let busy = $state(false);
  let message = $state("");
  const controller = new AbortController();
  onDestroy(() => controller.abort());
  $effect(() => {
    void revision;
    const owner = viewer;
    let expiry: ReturnType<typeof setTimeout>;
    const watcher = watch<SupporterBadgeVisibility>(
      50000,
      10000,
      async (init) => {
        const start = performance.now();
        const response = await fetch(url, { ...init, credentials: "same-origin" });
        if (!response.ok) throw new Error();
        const value = supporterBadgeVisibilitySchema.parse(await response.json());
        if (init.signal?.aborted || value.viewerRef !== owner) return null;
        clearTimeout(expiry);
        const lifetime =
          value.badgeUntil && value.serverTimeMs !== undefined
            ? Date.parse(value.badgeUntil) - value.serverTimeMs - (performance.now() - start)
            : 0;
        if (lifetime <= 0) value.supporterBadgeMonths = null;
        else if (lifetime < 60000)
          expiry = setTimeout(() => {
            if (badge === value) badge = { ...value, supporterBadgeMonths: null };
          }, lifetime);
        return value;
      },
      (value) => (badge = value),
    );
    return () => {
      clearTimeout(expiry);
      watcher.stop();
    };
  });
  async function change() {
    if (!badge || busy) return;
    const { intervalId, revision: version, enabled, viewerRef } = badge;
    busy = true;
    message = "";
    try {
      const response = await fetch(url, {
        method: "POST",
        cache: "no-store",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          intervalId,
          revision: version,
          enabled: !enabled,
          viewerRef,
          consentVersion: supporterBadgeConsentVersion,
        }),
      });
      if (!response.ok) throw new Error();
      message = enabled ? "公開を解除しました。" : "公開設定を保存しました。";
    } catch {
      message = "公開設定を保存できませんでした。設定を確認してください。";
    } finally {
      busy = false;
      revision++;
    }
  }
</script>

{#if badge?.intervalId || badge?.enabled || busy || message}
  <section
    aria-label={supporterBadgeVisibilityLabel}
    class="flex min-w-0 flex-col items-start gap-2"
  >
    <p class="m-0 text-sm font-semibold">{supporterBadgeVisibilityLabel}</p>
    <p class="m-0 text-sm text-muted">{supporterBadgeConsentText}</p>
    {#if busy || badge?.intervalId || badge?.enabled}
      <Button appearance="secondary" pending={busy} disabled={busy} onclick={change}>
        {busy ? "保存中" : badge?.enabled ? "公開を解除する" : "公開する"}
      </Button>
    {/if}
    {#if message}<p class="m-0 text-sm" role="status">{message}</p>{/if}
  </section>
{/if}
