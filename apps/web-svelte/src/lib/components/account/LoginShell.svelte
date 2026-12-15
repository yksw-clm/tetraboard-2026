<script lang="ts">
  import type { Snippet } from "svelte";
  import { defaultGameId, gameCatalog } from "@tetraboard/protocol/games";
  import PrivacyLinks from "../PrivacyLinks.svelte";
  import Button from "../ui/Button.svelte";
  let { children }: { children: Snippet } = $props();
</script>

<main class="flex flex-col gap-5 py-8 mx-auto w-full max-w-[600px] flex-1 justify-center px-5">
  {@render children()}
  <PrivacyLinks />
  <div class="text-center">
    <Button href={gameCatalog[defaultGameId].lobbyPath} appearance="quiet">ロビーへ</Button>
  </div>
</main>
