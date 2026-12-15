<script lang="ts">
  import type { GameId } from "@tetraboard/protocol/games";
  import { appThemeClasses, gameThemes } from "#lib/appTheme.ts";
  import Spinner from "../ui/Spinner.svelte";
  let { game, restoring = false }: { game: GameId; restoring?: boolean } = $props();
</script>

<main
  class={[
    "app-theme",
    appThemeClasses[gameThemes[game]],
    "lobby-background flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center text-sm text-ink leading-normal wrap-anywhere",
  ]}
>
  <div role="status" class="flex flex-col items-center gap-3 text-muted">
    <Spinner />
    <p>{restoring ? "練習対局を復元しています…" : "練習対局を読み込んでいます…"}</p>
  </div>
</main>
