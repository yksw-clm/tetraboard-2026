<script lang="ts">
  import Card from "../ui/Card.svelte";
  import Button from "../ui/Button.svelte";
  import Icon from "../ui/Icon.svelte";
  import { onMount } from "svelte";
  import type { TournamentSettings } from "@tetraboard/protocol";
  import LobbyRoomCard from "../lobby/LobbyRoomCard.svelte";
  import { readRooms } from "../lobby/readRooms.ts";
  import { poll } from "./poll.ts";
  let { tournamentId, game }: { tournamentId: number; game: TournamentSettings["game"] } =
    $props();
  let data = $state.raw<Awaited<ReturnType<typeof readRooms>>>();
  let error = $state<string>();
  let loaded = $state(false);
  let pendingSource = $state<string>();
  const loading = $derived(!loaded || !!pendingSource);
  const rooms = $derived(
    (data ?? []).filter(
      (room) => room.tournamentId === tournamentId && room.status === "playing",
    ),
  );
  const empty = $derived(loaded && !rooms.length && (!error || data));
  let request: AbortController | undefined;
  async function refresh(source?: string) {
    if (document.visibilityState !== "visible") return;
    if (source) pendingSource = source;
    if (request) return;
    const controller = new AbortController();
    request = controller;
    try {
      const next = await readRooms("all", controller.signal, game);
      if (!controller.signal.aborted) {
        data = next;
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
        request = undefined;
        loaded = true;
        pendingSource = undefined;
      }
    }
  }
  function cancel() {
    request?.abort();
    request = undefined;
    pendingSource = undefined;
  }
  onMount(() => {
    const stop = poll(refresh, 10000, cancel);
    return () => {
      stop();
      cancel();
    };
  });
</script>

<section aria-labelledby="tournament-rooms-title" class="min-w-0">
  <div class="mb-4 flex items-center justify-between gap-3">
    <h2 id="tournament-rooms-title" class="text-xl font-bold">進行中の部屋</h2>
    <Button
      appearance="quiet"
      size="compact"
      label="進行中の部屋を更新"
      disabled={loading}
      pending={pendingSource === "refresh"}
      onclick={() => void refresh("refresh")}
    >
      <Icon name="refresh" />
      更新
    </Button>
  </div>
  {#if error}
    <p role="alert" class="mb-3 text-sm text-danger">
      {error}
      <Button
        appearance="quiet"
        size="compact"
        disabled={loading}
        pending={pendingSource === "retry"}
        onclick={() => void refresh("retry")}
      >
        再試行
      </Button>
    </p>
  {/if}
  {#if !loaded}
    <p role="status" class="py-5 text-sm text-muted">進行中の部屋を読み込んでいます…</p>
  {/if}
  {#if rooms.length > 0}
    <ul
      aria-label="進行中の部屋一覧"
      class="m-0 grid list-none grid-cols-2 gap-3 p-0 [@media(max-width:767px)]:grid-cols-1"
    >
      {#each rooms as room (room.id + ":" + room.instanceId)}
        <li class="min-w-0"><LobbyRoomCard {room} watchOnly /></li>{/each}
    </ul>
  {/if}
  {#if empty}
    <Card
      wrapContent={false}
      class="items-center justify-center p-5 text-center text-sm text-muted"
    >
      進行中の部屋はありません。
    </Card>
  {/if}
</section>
