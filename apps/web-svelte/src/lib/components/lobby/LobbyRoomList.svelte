<script lang="ts">
  import type { LobbyRoomCard as RoomData } from "@tetraboard/protocol/general-lobby";
  import LobbyRoomCard from "./LobbyRoomCard.svelte";

  let {
    rooms,
    limit,
    gameLink,
    onJoin,
  }: {
    rooms: RoomData[];
    limit?: number;
    gameLink: boolean;
    onJoin?: (room: RoomData) => void;
  } = $props();
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex (一覧をキーボードでスクロールできるようにします。) -->
<ul
  aria-label="公開ルーム一覧"
  tabindex={limit === undefined ? 0 : undefined}
  class={[
    "m-0 grid list-none gap-3 p-0",
    gameLink ? "grid-cols-2 [@media(max-width:767px)]:grid-cols-1" : "grid-cols-1",
  ]}
>
  {#each limit === undefined ? rooms : rooms.slice(0, limit) as room (room.id + ":" + room.instanceId)}
    <li class="min-w-0"><LobbyRoomCard {gameLink} {room} {onJoin} /></li>
  {/each}
</ul>
