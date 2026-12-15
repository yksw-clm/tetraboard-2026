<script lang="ts">
  import type { LobbyRoomCard as RoomData } from "@tetraboard/protocol/general-lobby";
  import Icon from "../ui/Icon.svelte";
  import Button from "../ui/Button.svelte";
  import PublicRooms from "./PublicRooms.svelte";
  import LobbyGameGrid from "./LobbyGameGrid.svelte";
  import type { CapacityFilter } from "./readRooms.ts";

  let list = $state<HTMLDivElement>()!;
  let { onJoin }: { onJoin?: (room: RoomData) => void } = $props();
  let capacity = $state<CapacityFilter>("all");
  let selecting = $state(false);
  const capacities = [
    ["all", "すべて"],
    [4, "四人用"],
    [2, "二人用"],
  ] as const;
</script>

<PublicRooms
  emptyHint="ルームを作って友達を招待するか、ゲーム一覧から各ゲームのロビーへ進めます。"
  {onJoin}
  {capacity}
  onFilter={() => (list.scrollTop = 0)}
>
  {#snippet create()}
    <Button onclick={() => (selecting = true)}><Icon name="plus" />ルームを作る</Button>
  {/snippet}
  {#snippet filters()}
    <div
      role="group"
      aria-label="公開ルームの人数"
      class="inline-flex rounded-full bg-primary/5 p-1"
    >
      {#each capacities as [value, label]}
        <Button
          size="compact"
          appearance={capacity === value ? "primary" : "quiet"}
          pressed={capacity === value}
          class="min-h-9! rounded-full! px-4! text-xs"
          onclick={() => {
            list.scrollTop = 0;
            capacity = value;
          }}
        >
          {label}
        </Button>
      {/each}
    </div>
  {/snippet}
  {#snippet children(cards, overlay)}
    <div class="relative">
      <div
        bind:this={list}
        class="max-h-[480px] overflow-y-auto overscroll-contain [scrollbar-width:thin] [@media(max-width:767px)]:max-h-[400px]"
      >
        {@render cards()}
      </div>
      {@render overlay()}
    </div>
  {/snippet}
</PublicRooms>
{#if selecting}
  {#await import("../ui/Modal.svelte") then modal}
    <modal.default title="ゲームを選択" bind:open={selecting}>
      <LobbyGameGrid create />
    </modal.default>
  {/await}
{/if}
