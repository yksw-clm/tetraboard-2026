<script lang="ts">
  import type { Snippet } from "svelte";
  import ShogiAppearanceProvider from "#lib/board/shogi/ShogiAppearanceProvider.svelte";
  import { useBoardAppearance } from "./boardAppearance.svelte.ts";
  let { standard, children }: { standard: boolean; children: Snippet } = $props();
  const appearance = useBoardAppearance();
</script>

{#snippet loading()}
  <div
    role="status"
    class="absolute inset-0 grid content-start justify-items-center rounded-md bg-default/30 px-2 pt-[12%] text-center text-sm text-default-600"
  >
    盤面を読み込んでいます…
  </div>
{/snippet}

<ShogiAppearanceProvider
  {standard}
  selected={appearance?.shogi ?? "classic"}
  spritePlaceholder={loading}
  boardPlaceholder={appearance?.pending ? loading : undefined}
>
  {@render children()}
</ShogiAppearanceProvider>
