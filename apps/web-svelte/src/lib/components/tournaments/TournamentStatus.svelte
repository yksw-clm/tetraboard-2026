<script lang="ts">
  import {
    tournamentStatusLabels,
    type TournamentStage,
    type GameId,
  } from "@tetraboard/protocol";
  import { appThemeClasses, gameThemes } from "#lib/appTheme.ts";
  let { stage, game }: { stage: TournamentStage; game: GameId } = $props();
</script>

<span
  class={`inline-flex shrink-0 items-center gap-1.5 rounded-full bg-surface-muted px-2.5 py-0.5 text-[11px] font-bold text-brand ${stage === "active" ? appThemeClasses[gameThemes[game]] : ""}`}
>
  {#if stage === "active"}
    <span class="relative flex size-2" aria-hidden="true">
      <span
        class="absolute inline-flex size-full animate-ping rounded-full bg-brand opacity-40 motion-reduce:animate-none"
      ></span>
      <span class="relative inline-flex size-2 rounded-full bg-brand"></span>
    </span>
  {/if}
  {tournamentStatusLabels[stage]}
</span>
