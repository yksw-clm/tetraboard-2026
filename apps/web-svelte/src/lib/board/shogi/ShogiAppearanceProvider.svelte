<script lang="ts">
  import type { Snippet } from "svelte";
  import {
    classicSprites,
    loadShogiSprites,
    prepareShogiSprites,
    type ShogiSprites,
  } from "@tetraboard/shogi-ui/images";
  import type { ShogiAppearanceId } from "@tetraboard/shogi-ui/presentation";
  import { provideAppearance } from "./context.ts";

  let {
    selected,
    standard = false,
    prepared,
    boardPlaceholder,
    spritePlaceholder,
    children,
  }: {
    selected: ShogiAppearanceId;
    standard?: boolean;
    prepared?: ShogiSprites;
    boardPlaceholder?: Snippet;
    spritePlaceholder?: Snippet;
    children: Snippet;
  } = $props();

  let ready = $state.raw<{ id: ShogiAppearanceId; standard: boolean; sprites: ShogiSprites }>();
  let failed = $state<Partial<Record<ShogiAppearanceId, true>>>({});
  const requested = $derived(selected !== "classic" && !failed[selected] ? selected : null);
  $effect(() => {
    const id = requested;
    const game = standard;
    if (!id || prepared) return;
    let current = true;
    void (async () => {
      try {
        const sprites = await loadShogiSprites(id);
        if (!current) return;
        const ok = await prepareShogiSprites(sprites, game);
        if (!current) return;
        if (ok) ready = { id, standard: game, sprites };
        else failed[id] = true;
      } catch {
        if (current) failed[id] = true;
      }
    })();
    return () => {
      current = false;
    };
  });
  const appearance = $derived.by(() => {
    const id = requested;
    const sprites =
      prepared ?? (ready?.id === id && ready?.standard === standard ? ready.sprites : undefined);
    return id && sprites
      ? {
          id,
          sprites,
          boardPlaceholder,
          onPieceError: () => {
            failed[id] = true;
          },
        }
      : {
          id: "classic" as const,
          sprites: classicSprites,
          boardPlaceholder: boardPlaceholder ?? (id ? spritePlaceholder : undefined),
        };
  });
  provideAppearance(() => appearance);
</script>

{@render children()}
