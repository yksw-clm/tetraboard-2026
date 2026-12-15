<script lang="ts">
  import { howToPlayPath } from "@tetraboard/protocol/how-to-play-metadata";
  import type { LobbyGameRatings } from "@tetraboard/protocol/general-lobby";
  import { session, loadSession } from "#lib/client/session.svelte.ts";
  import { createFetchStore, watchFetchOnReturn } from "#lib/client/fetchStore.ts";
  import Button from "../ui/Button.svelte";
  import LobbyGameGrid from "./LobbyGameGrid.svelte";

  let { placements }: { placements: Record<string, number> } = $props();
  const user = $derived(session.current.status === "signed-in" ? session.current.user : null);
  const registered = $derived(Boolean(user && !user.isGuest));
  const ready = $derived(
    session.current.status === "signed-in" || session.current.status === "signed-out",
  );
  let retrying = $state(false);
  const identity = $derived(
    JSON.stringify([user?.profileId, user?.username, user?.viewerRef, registered, ready]),
  );
  const store = $derived(createFetchStore<LobbyGameRatings>(identity));
  let snapshot = $state.raw<ReturnType<typeof store.getSnapshot>>({
    data: null,
    loading: true,
    error: false,
  });
  const ratings = $derived({
    registered,
    games: ready ? snapshot.data?.games : undefined,
    loading: session.current.status === "loading" || retrying || (ready && snapshot.loading),
    error: session.current.status === "error" || (!snapshot.data && snapshot.error),
  });
  async function read(signal: AbortSignal) {
    const [{ lobbyGameRatingsSchema }, { lobbyRequest }] = await Promise.all([
      import("@tetraboard/protocol/general-lobby"),
      import("./lobbyRequest.ts"),
    ]);
    signal.throwIfAborted();
    const data = await lobbyRequest("/lobby/game-ratings", lobbyGameRatingsSchema, signal);
    signal.throwIfAborted();
    if (
      registered
        ? !data.viewer ||
          data.viewer.profileId !== (user?.profileId ?? null) ||
          data.viewer.username !== (user?.username ?? null)
        : data.viewer
    ) {
      void loadSession();
      throw new Error("Account changed");
    }
    return data;
  }
  $effect(() => {
    const current = store;
    const update = () => (snapshot = current.getSnapshot());
    update();
    if (!ready) return;
    const unsubscribe = current.subscribe(update);
    const load = (age: number) => {
      if (!document.hidden) void current.load(read, age);
    };
    const timer = setTimeout(() => load(0), 0);
    const stop = watchFetchOnReturn(() => load(60_000));
    return () => {
      clearTimeout(timer);
      stop();
      unsubscribe();
      current.cancel();
    };
  });
  async function retry() {
    if (session.current.status === "error") {
      retrying = true;
      await loadSession();
      retrying = false;
    } else if (ready && !document.hidden) await store.retry(read);
  }
</script>

<section aria-labelledby="game-list-title" class="min-w-0">
  <div class="mb-1 flex flex-wrap items-center gap-x-4">
    <h2 id="game-list-title" class="text-xl font-bold">ゲーム一覧</h2>
    <a
      href={howToPlayPath}
      class="inline-flex min-h-11 items-center rounded-control text-sm font-semibold text-brand underline focus-visible:outline-[3px] focus-visible:outline-focus"
      >遊び方ガイド</a
    >
  </div>
  <LobbyGameGrid {ratings} {placements} />
  <div class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
    {#if ready && !registered}<a href="/login" class="text-brand underline"
        >ログインすると自分のレートを確認できます</a
      >{/if}
    {#if ratings.loading}<span role="status">レート情報を読み込んでいます…</span>{/if}
    {#if ratings.error || Object.values(ratings.games ?? {}).some(({ summary }) => summary?.status === "error")}
      <Button appearance="quiet" size="compact" pending={ratings.loading} onclick={retry}
        >レート情報を再取得</Button
      >
    {/if}
  </div>
</section>
