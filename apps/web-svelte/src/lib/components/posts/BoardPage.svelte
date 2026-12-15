<script lang="ts">
  import { setContext } from "svelte";
  import { modalDefaultClass } from "../../appTheme.ts";
  import type { LobbyGame } from "../../../params/lobbyGame.ts";
  import type { Timeline, Detail } from "./api.ts";
  import { viewerKey } from "./board.svelte.ts";
  import BoardView from "./BoardView.svelte";
  let {
    data,
  }: {
    data: {
      game: LobbyGame | null;
      number: number | null;
      initial: Timeline | Detail | null;
      origin: string;
      indexable: boolean;
    };
  } = $props();
  // セッションを再確認している間だけ入力欄が外れても、同じページと本人なら再開できます。
  const currentPage = $derived<{ data: typeof data; draft?: import("./draft.svelte.ts").Draft }>({
    data,
  });
  setContext(modalDefaultClass, "game-theme-default");
  const viewer = $derived(viewerKey());
</script>

{#key data.initial}
  {#key viewer}
    <BoardView {...data} {viewer} {currentPage} />
  {/key}
{/key}
