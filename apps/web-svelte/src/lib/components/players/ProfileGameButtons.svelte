<script lang="ts">
  import { gameIds, gameCatalog, type GameId } from "@tetraboard/protocol/games";
  import LobbyBoardPreview from "../lobby/LobbyBoardPreview.svelte";
  import Button from "../ui/Button.svelte";
  let {
    game,
    labels,
    onchange,
  }: {
    game: GameId;
    labels?: Partial<Record<GameId, string | number>>;
    onchange: (id: GameId) => void;
  } = $props();
</script>

<div role="group" aria-label="プロフィールのゲーム" class="flex flex-wrap gap-2">
  {#each gameIds as id}
    {@const label = labels?.[id]}
    <Button
      appearance={id === game ? "primary" : "secondary"}
      size="compact"
      class="min-h-11! px-3! text-sm!"
      pressed={id === game}
      onclick={() => {
        if (id !== game) onchange(id);
      }}
    >
      <LobbyBoardPreview game={id} compact class="w-6! rotate-0! shadow-none!" />
      <span class="text-left">
        <span>{gameCatalog[id].name}</span>
        {#if label !== undefined}<strong class="block text-xs font-bold tabular-nums">
            {label}
          </strong>{/if}
      </span>
    </Button>
  {/each}
</div>
