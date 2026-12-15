<script lang="ts">
  import { onMount, tick } from "svelte";
  import { getPlayerTournamentWinsContract as contract } from "@tetraboard/protocol";
  import { tournamentDetailPath } from "@tetraboard/protocol/tournament-pages";
  import Button from "../ui/Button.svelte";
  import Modal from "../ui/Modal.svelte";
  let {
    profileId,
    onclose,
    onmissing,
  }: { profileId: string; onclose: () => void; onmissing: () => void } = $props();
  type History = ReturnType<typeof contract.historyResponse.parse>;
  const formatter = new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "long",
    day: "numeric",
  });
  let items = $state.raw<History["items"]>([]);
  let cursor = $state<number | null>(null);
  let loading = $state(false);
  let failed = $state(false);
  let started = $state(false);
  let body = $state<HTMLDivElement>();
  const controller = new AbortController();
  onMount(() => {
    void load();
    return () => controller.abort();
  });
  async function load(button?: HTMLElement) {
    if (loading) return;
    if (button) {
      button.focus({ preventScroll: true });
      started = true;
    }
    loading = true;
    failed = false;
    const index = items.length;
    try {
      const url =
        "/api" +
        contract.path.replace(":profileId", profileId) +
        "?view=history" +
        (cursor === null ? "" : "&cursor=" + cursor);
      const response = await fetch(url, { cache: "no-store", signal: controller.signal });
      if (controller.signal.aborted) return;
      if (response.status === 404) return onmissing();
      if (!response.ok) throw new Error();
      const page = contract.historyResponse.parse(await response.json());
      if (controller.signal.aborted) return;
      if (page.profileId !== profileId) throw new Error();
      items = [...items, ...page.items];
      cursor = page.nextCursor;
    } catch {
      failed = true;
    } finally {
      loading = false;
    }
    await tick();
    if (
      button &&
      !failed &&
      !controller.signal.aborted &&
      (document.activeElement === button ||
        (!button.isConnected && document.activeElement === document.body))
    ) {
      const links = body?.querySelectorAll<HTMLAnchorElement>("li a");
      (links?.[Math.min(index, items.length - 1)] ?? body?.querySelector("p"))?.focus();
    }
  }
</script>

<Modal open title="大会の優勝歴" {onclose} scrollBody bind:body>
  {#if items.length}
    <ul class="m-0 grid min-w-0 list-none gap-3 p-0">
      {#each items as { id, name, startsAtMs } (id)}
        <li class="grid min-w-0 gap-1 rounded-control border border-solid border-line p-3">
          <p class="m-0 font-bold whitespace-pre-line wrap-anywhere">{name}</p>
          <p class="m-0 text-sm text-muted">{formatter.format(startsAtMs)}</p>
          <Button
            href={tournamentDetailPath(id)}
            label="{name}の結果を見る"
            size="compact"
            class="justify-self-start"
          >
            結果を見る
          </Button>
        </li>{/each}
    </ul>
  {/if}
  {#if loading}<p role="status" class="m-0 text-sm text-muted">大会の優勝歴を読み込んでいます…</p>
  {:else if failed}<p role="alert" class="m-0 text-sm text-danger">
      大会の優勝歴を取得できませんでした。
    </p>
  {:else if !items.length}<p tabindex="-1" class="m-0 text-sm text-muted">
      大会の優勝歴はありません。
    </p>{/if}
  {#if cursor !== null || failed || (loading && started)}
    <Button
      appearance="secondary"
      size="compact"
      class="self-start"
      pending={loading}
      onclick={(event) => load(event.currentTarget as HTMLElement)}
    >
      {failed || cursor === null ? "再試行" : "もっと見る"}
    </Button>
  {/if}
</Modal>
