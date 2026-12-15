<script lang="ts">
  import type { Snippet } from "svelte";
  import type { GameId } from "@tetraboard/protocol/games";
  import { appThemeClasses, gameThemes } from "../../appTheme.ts";
  import ProfileGameButtons from "../players/ProfileGameButtons.svelte";
  import PrivacyLinks from "../PrivacyLinks.svelte";
  let {
    game,
    onchange,
    labels,
    profile,
    children,
  }: {
    game: GameId;
    onchange: (id: GameId) => void;
    labels?: Partial<Record<GameId, string | number>>;
    profile?: Snippet;
    children: Snippet;
  } = $props();
</script>

<div
  class={[
    "lobby-background text-ink min-h-[calc(100dvh-69px)] [@media(max-width:650px)]:min-h-[calc(100dvh-61px)]",
    appThemeClasses[gameThemes[game]],
  ]}
>
  <main class="flex flex-col gap-5 py-8 mx-auto max-w-[1148px] px-6 [@media(max-width:650px)]:px-5">
    {@render profile?.()}
    <ProfileGameButtons {game} {onchange} {labels} />
    {@render children()}
    <PrivacyLinks />
  </main>
</div>
