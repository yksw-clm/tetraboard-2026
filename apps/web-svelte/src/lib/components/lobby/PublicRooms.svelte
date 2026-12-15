<script lang="ts">
  import type { LobbyRoomCard as RoomData } from "@tetraboard/protocol/general-lobby";
  import { sameFetchedValue } from "#lib/client/fetchStore.ts";
  import type { CapacityFilter } from "./readRooms.ts";
  import Icon from "../ui/Icon.svelte";
  import Button from "../ui/Button.svelte";
  import SkeletonCard from "../ui/SkeletonCard.svelte";
  import Spinner from "../ui/Spinner.svelte";
  import type { Snippet } from "svelte";

  import { gameCatalog, type GameId } from "@tetraboard/protocol/games";
  let {
    game,
    emptyHint,
    capacity = "all",
    onJoin,
    onFilter,
    create,
    filters,
    children,
  }: {
    game?: GameId;
    emptyHint: string;
    capacity?: CapacityFilter;
    onJoin?: (room: RoomData) => void;
    onFilter: () => void;
    create?: Snippet;
    filters?: Snippet;
    children: Snippet<
      [cards: Snippet<[limit?: number]>, overlay: Snippet, count: number, empty: boolean]
    >;
  } = $props();
  const modes = [
    ["all", "すべて"],
    ["singles", "シングルス"],
    ["doubles", "ダブルス"],
  ] as const;
  let mode = $state<(typeof modes)[number][0]>("all");
  let joinable = $state(false);
  let data = $state.raw<RoomData[]>();
  let error = $state<string>();
  let pending = $state(false);
  let initial = $state(true);
  let LobbyRoomList = $state<typeof import("./LobbyRoomList.svelte").default>();
  let request: AbortController | undefined;
  const rooms = $derived(
    (data ?? []).filter(
      (room) =>
        (mode === "all" || room.mode === mode) &&
        (!joinable || (room.status === "waiting" && room.openSeats > 0)),
    ),
  );
  async function refresh(manual = false) {
    if (document.visibilityState !== "visible") return;
    if (manual) pending = true;
    if (request) return;
    const controller = new AbortController();
    request = controller;
    try {
      const { readRooms } = await import("./readRooms.ts");
      controller.signal.throwIfAborted();
      const next = await readRooms(capacity, controller.signal, game);
      if (next.length && !controller.signal.aborted)
        LobbyRoomList ??= (await import("./LobbyRoomList.svelte")).default;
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
    const scope = game;
    initial = true;
    error = data = undefined;
    const load = () => {
      if (scope === game && filter === capacity) void refresh();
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

{#snippet cards(limit?: number)}
  {#if initial}
    <div class={["grid gap-3", !game && "[@media(min-width:768px)]:grid-cols-2"]}>
      <p role="status" class="sr-only">公開ルームを読み込んでいます…</p>
      <SkeletonCard class="h-34" /><SkeletonCard class="h-34" />
    </div>
  {:else if rooms.length && LobbyRoomList}
    <LobbyRoomList {rooms} {limit} gameLink={!game} {onJoin} />
  {:else if data}
    <div
      class="card card--default rounded-panel border border-line bg-white {game
        ? 'min-h-[240px] flex-1'
        : 'min-h-[140px]'} items-center justify-center gap-2 border-dashed p-5 text-center shadow-none"
    >
      <Icon name="users" class="text-primary" />
      <h3 class="text-[15px]">
        {joinable
          ? "参加できる公開ルームはありません"
          : capacity !== "all"
            ? (capacity === 4 ? "四人" : "二人") + "用の公開ルームはありません"
            : mode !== "all"
              ? (mode === "singles" ? "シングルス" : "ダブルス") + "の公開ルームはありません"
              : "公開ルームはまだありません"}
      </h3>
      <p class="text-xs text-muted">
        {emptyHint}
      </p>
    </div>
  {/if}
{/snippet}
{#snippet overlay()}
  {#if pending}
    <div
      role="status"
      aria-label="公開ルームを更新しています"
      class="pointer-events-none absolute inset-0 grid place-items-center rounded-panel bg-white/60"
    >
      <span class="sr-only">公開ルームを読み込んでいます…</span><Spinner small />
    </div>
  {/if}
{/snippet}

<section
  aria-labelledby="public-rooms-title"
  class={game ? "flex h-full min-w-0 flex-col" : "min-w-0"}
>
  <div
    class={[
      "mb-4 flex flex-wrap items-center justify-between gap-3",
      game && "[@media(max-width:767px)]:mb-1",
    ]}
  >
    <div class="flex items-center gap-3">
      <h2 id="public-rooms-title" class="text-xl font-bold">
        {game ? "公開ルーム" : "公開ルーム一覧"}
      </h2>
      <span class="text-xs text-muted">{rooms.length}{game ? "部屋" : "件"}</span>
    </div>
    <div class="ml-auto flex items-center gap-2">
      {@render create?.()}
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
  <div
    class={[
      "mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2",
      game &&
        "[@media(max-width:767px)]:mb-1 [@media(max-width:767px)]:gap-x-2 [@media(max-width:767px)]:gap-y-0",
    ]}
  >
    {#if game && gameCatalog[game].hasModes}
      <div
        role="group"
        aria-label="公開ルームの対局モード"
        class="inline-flex rounded-full bg-primary/5 p-1"
      >
        {#each modes as [value, label]}
          <Button
            size="compact"
            appearance={mode === value ? "primary" : "quiet"}
            pressed={mode === value}
            class="min-h-9! rounded-full! px-4! text-xs"
            onclick={() => {
              onFilter();
              mode = value;
            }}
          >
            {label}
          </Button>
        {/each}
      </div>
    {:else}
      {@render filters?.()}
    {/if}
    <label
      class="ml-auto inline-flex min-h-11 cursor-pointer items-center gap-2 text-xs text-muted"
    >
      <input
        type="checkbox"
        bind:checked={joinable}
        class="size-[18px] accent-primary"
        onchange={onFilter}
      />
      参加できるルームのみ
    </label>
  </div>
  {#if error}<p role="alert" class="mb-3 text-sm text-danger">
      {error}「更新」からもう一度お試しください。
    </p>{/if}

  {@render children(cards, overlay, rooms.length, !!data && !rooms.length)}
</section>
