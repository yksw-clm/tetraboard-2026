<script lang="ts">
  import { gameCatalog, type GameId } from "@tetraboard/protocol/games";
  let { game, link = false }: { game: GameId; link?: boolean } = $props();
  import { gameThemes, appThemeClasses } from "../../appTheme.ts";
  const classes = $derived([
    appThemeClasses[gameThemes[game]],
    "inline-flex shrink-0 rounded-control bg-surface-muted px-2 py-1 text-xs font-semibold text-brand",
  ]);
</script>

{#if link}<a
    href={gameCatalog[game].lobbyPath}
    data-sveltekit-reload
    class={[classes, "no-underline hover:underline"]}
  >
    {gameCatalog[game].name}
  </a>
{:else}<span class={classes}>{gameCatalog[game].name}</span>{/if}
