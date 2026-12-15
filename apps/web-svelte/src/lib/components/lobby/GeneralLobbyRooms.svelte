<script lang="ts">
  import type { LobbyRoomCard as RoomData } from "@tetraboard/protocol/general-lobby";
  import { sameFetchedValue } from "#lib/client/fetchStore.ts";
  import type { CapacityFilter } from "./readRooms.ts";
  import Icon from "../ui/Icon.svelte";
  import Button from "../ui/Button.svelte";
  import SkeletonCard from "../ui/SkeletonCard.svelte";
  import Spinner from "../ui/Spinner.svelte";
  import LobbyGameGrid from "./LobbyGameGrid.svelte";

  let { onJoin }: { onJoin?: (room: RoomData) => void } = $props();
  let capacity = $state<CapacityFilter>("all");
  let joinable = $state(false);
  let selecting = $state(false);
  let list = $state<HTMLDivElement>()!;
  let data = $state.raw<RoomData[]>();
  let error = $state<string>();
  let pending = $state(false);
  let initial = $state(true);
  let LobbyRoomCard = $state<typeof import("./LobbyRoomCard.svelte").default>();
  let request: AbortController | undefined;
  const rooms = $derived(
    (data ?? []).filter((room) => !joinable || (room.status === "waiting" && room.openSeats > 0)),
  );
  const filters = [
    ["all", "すべて"],
    [4, "四人用"],
    [2, "二人用"],
  ] as const;

  async function refresh(manual = false) {
    if (document.visibilityState !== "visible") return;
    if (manual) pending = true;
    if (request) return;
    const controller = new AbortController();
    request = controller;
    try {
      const { readRooms } = await import("./readRooms.ts");
      controller.signal.throwIfAborted();
      const next = await readRooms(capacity, controller.signal);
      if (next.length && !controller.signal.aborted)
        LobbyRoomCard ??= (await import("./LobbyRoomCard.svelte")).default;
      if (!controller.signal.aborted) {
        if (!sameFetchedValue(data, next)) data = next;
        error = undefined;
      }
    } catch (e) {
      if (!controller.signal.aborted)
        error =
          e instanceof Error && !(e instanceof TypeError) && e.name !== "ZodError"
            ? e.message
            : "一覧を取得できませんでした。";
    } finally {
      if (request === controller) {
        initial = pending = false;
        request = undefined;
      }
    }
  }
  function cancel() {
    request?.abort();
    request = undefined;
    pending = false;
  }
  $effect(() => {
    const filter = capacity;
    initial = true;
    error = data = undefined;
    const load = () => {
      if (filter === capacity) void refresh();
    };
    const timer = setTimeout(load, 0);
    const interval = setInterval(load, 10_000);
    const visible = () => (document.hidden ? cancel() : load());
    document.addEventListener("visibilitychange", visible);
    return () => {
      clearTimeout(timer);
      clearInterval(interval);
      document.removeEventListener("visibilitychange", visible);
      cancel();
    };
  });
</script>

<section aria-labelledby="public-rooms-title" class="min-w-0">
  <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
    <div class="flex items-center gap-3">
      <h2 id="public-rooms-title" class="text-xl font-bold">公開ルーム一覧</h2>
      <span class="text-xs text-muted">{rooms.length}件</span>
    </div>
    <div class="ml-auto flex items-center gap-2">
      <Button onclick={() => (selecting = true)}><Icon name="plus" />ルームを作る</Button>
      <Button
        size="compact"
        appearance="quiet"
        class="px-2!"
        label="公開ルームを更新"
        onclick={() => refresh(true)}
        disabled={initial || pending}
        {pending}
      >
        <Icon name="refresh" /><span class="sr-only">更新</span>
      </Button>
    </div>
  </div>
  <div class="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
    <div
      role="group"
      aria-label="公開ルームの人数"
      class="inline-flex rounded-full bg-primary/5 p-1"
    >
      {#each filters as [value, label]}
        <Button
          size="compact"
          appearance={capacity === value ? "primary" : "quiet"}
          pressed={capacity === value}
          class="min-h-9! rounded-full! px-4! text-xs"
          onclick={() => {
            list.scrollTop = 0;
            capacity = value;
          }}>{label}</Button
        >
      {/each}
    </div>
    <label
      class="ml-auto inline-flex min-h-11 cursor-pointer items-center gap-2 text-xs text-muted"
    >
      <input
        type="checkbox"
        bind:checked={joinable}
        class="size-[18px] accent-primary"
        onchange={() => (list.scrollTop = 0)}
      />
      参加できるルームのみ
    </label>
  </div>
  {#if error}<p role="alert" class="mb-3 text-sm text-danger">
      {error}「更新」からもう一度お試しください。
    </p>{/if}
  <div class="relative">
    <div
      bind:this={list}
      class="max-h-[480px] overflow-y-auto overscroll-contain [scrollbar-width:thin] [@media(max-width:767px)]:max-h-[400px]"
    >
      {#if initial}
        <div class="grid gap-3 [@media(min-width:768px)]:grid-cols-2">
          <p role="status" class="sr-only">公開ルームを読み込んでいます…</p>
          <SkeletonCard class="h-34" /><SkeletonCard class="h-34" />
        </div>
      {:else if rooms.length && LobbyRoomCard}
        <!-- svelte-ignore a11y_no_noninteractive_tabindex (一覧をキーボードでスクロールできるようにします。) -->
        <ul
          aria-label="公開ルーム一覧"
          tabindex="0"
          class="m-0 grid list-none gap-3 p-0 grid-cols-2 [@media(max-width:767px)]:grid-cols-1"
        >
          {#each rooms as room (room.id + ":" + room.instanceId)}
            <li class="min-w-0"><LobbyRoomCard {room} {onJoin} /></li>
          {/each}
        </ul>
      {:else if data}
        <div
          class="card card--default rounded-panel border border-line bg-white min-h-[140px] items-center justify-center gap-2 border-dashed p-5 text-center shadow-none"
        >
          <Icon name="users" class="text-primary" />
          <h3 class="text-[15px]">
            {joinable
              ? "参加できる公開ルームはありません"
              : capacity === "all"
                ? "公開ルームはまだありません"
                : (capacity === 4 ? "四人" : "二人") + "用の公開ルームはありません"}
          </h3>
          <p class="text-xs text-muted">
            ルームを作って友達を招待するか、ゲーム一覧から各ゲームのロビーへ進めます。
          </p>
        </div>
      {/if}
    </div>
    {#if pending}
      <div
        role="status"
        aria-label="公開ルームを更新しています"
        class="pointer-events-none absolute inset-0 grid place-items-center rounded-panel bg-white/60"
      >
        <span class="sr-only">公開ルームを読み込んでいます…</span><Spinner small />
      </div>
    {/if}
  </div>
</section>
{#if selecting}
  {#await import("../ui/Modal.svelte") then modal}
    <modal.default title="ゲームを選択" bind:open={selecting}>
      <LobbyGameGrid create />
    </modal.default>
  {/await}
{/if}
