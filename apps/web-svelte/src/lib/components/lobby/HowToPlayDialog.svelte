<script lang="ts">
  import Modal from "../ui/Modal.svelte";
  import Button from "../ui/Button.svelte";
  import { gameThemes } from "#lib/appTheme.ts";
  import { gameCatalog } from "@tetraboard/protocol/games";
  import type { LobbyGame } from "../../../params/lobbyGame.ts";
  let { game, onclose }: { game: LobbyGame; onclose: () => void } = $props();
  const rules = {
    shogi: () => import("./rules/ShogiRules.svelte"),
    reversi: () => import("./rules/ReversiRules.svelte"),
    gomoku: () => import("./rules/GomokuRules.svelte"),
    "four-shogi": () => import("./rules/FourShogiRules.svelte"),
    "four-reversi": () => import("./rules/FourReversiRules.svelte"),
    "four-gomoku": () => import("./rules/FourGomokuRules.svelte"),
  };
</script>

<Modal open title="{gameCatalog[game].name}の遊び方" theme={gameThemes[game]} {onclose}>
  <div
    class="flex flex-col gap-[22px] [&_h3]:mb-[6px] [&_h3]:text-[15px] [&_section_p]:text-help-copy [&_section_p]:text-[13px] [&_section_p]:leading-[1.9] [&_section_p+p]:mt-2"
  >
    {#await rules[game]()}
      <span role="status" class="sr-only">画面を読み込んでいます…</span>
    {:then body}
      <body.default />
    {/await}
    <Button class="w-full min-h-12!" onclick={onclose}>
      {game === "shogi" || game === "four-shogi" ? "わかった" : "わかった、遊んでみよう"}
    </Button>
  </div>
</Modal>
