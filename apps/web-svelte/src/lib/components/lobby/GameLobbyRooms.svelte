<script lang="ts">
  import type { LobbyRoomCard as RoomData } from "@tetraboard/protocol/general-lobby";
  import Icon from "../ui/Icon.svelte";
  import Button from "../ui/Button.svelte";
  import PublicRooms from "./PublicRooms.svelte";
  import type { GameId } from "@tetraboard/protocol/games";

  let list = $state<HTMLDivElement>()!;
  let { game, onJoin }: { game: GameId; onJoin: (room: RoomData) => void } = $props();
  let expanded = $state(false);
  function expand(value: boolean) {
    expanded = value;
    list.scrollTop = 0;
  }
</script>

<PublicRooms
  emptyHint="CPUと遊ぶか、ルームを作って友達を招待できます。"
  {game}
  {onJoin}
  onFilter={() => expand(false)}
>
  {#snippet children(cards, overlay, count, stretch)}
    <div class={stretch ? "relative flex min-h-0 flex-1 flex-col" : "relative"}>
      <div
        bind:this={list}
        class={stretch
          ? "flex min-h-0 flex-1 flex-col"
          : expanded
            ? "max-h-[720px] overflow-y-auto overscroll-contain [scrollbar-width:thin] [@media(max-width:767px)]:max-h-[400px]"
            : ""}
      >
        {@render cards(expanded ? undefined : 3)}
      </div>
      {@render overlay()}
    </div>
    {#if count > 3 || expanded}
      <Button
        appearance="secondary"
        class="mt-3 w-full min-h-11! text-sm!"
        {expanded}
        hasPopup={false}
        onclick={() => expand(!expanded)}
      >
        <Icon name="chevronDown" class={expanded ? "rotate-180" : ""} />{expanded
          ? "ルームを折りたたむ"
          : `すべてのルームを見る（${count}部屋）`}
      </Button>
    {/if}
  {/snippet}
</PublicRooms>
