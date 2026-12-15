<script lang="ts">
  import type { Snippet } from "svelte";
  import type { watchDecorations } from "./publicDecorations.ts";
  let {
    profileId,
    scope,
    children,
  }: { profileId: string | null; scope: string; children: Snippet<[number | null]> } = $props();
  let src = $state<string>();
  let reserve = $state(false);
  let months = $state<number | null>(null);
  let watcher = $state.raw<ReturnType<typeof watchDecorations>>();
  $effect(() => {
    const id = profileId;
    void scope;
    if (!id) return;
    let active = true;
    void import("./publicDecorations.ts").then(({ watchDecorations }) => {
      if (active)
        watcher = watchDecorations(
          id,
          window.location.pathname,
          (url, placeholder) => {
            src = url;
            reserve = placeholder;
          },
          (value) => (months = value),
        );
    });
    return () => {
      active = false;
      watcher?.stop();
      watcher = undefined;
    };
  });
</script>

{#if src}
  <img
    class="aspect-[4/1] w-full rounded-lg h-auto object-cover"
    {src}
    width="1200"
    height="300"
    alt="プロフィールのヘッダー画像"
    onload={() => watcher?.loaded()}
    onerror={() => watcher?.failed()}
    draggable="false"
  />
{:else if reserve}<div
    class="aspect-[4/1] w-full rounded-lg bg-surface-muted"
    aria-hidden="true"
  ></div>{/if}
{@render children(months)}
