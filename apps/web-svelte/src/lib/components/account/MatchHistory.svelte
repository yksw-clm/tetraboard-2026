<script lang="ts">
  import { untrack } from "svelte";
  import {
    isRatedMatchmakingGame,
    matchHistoryFilterSchema,
    type RoomMode,
    type GameId,
    type MatchHistoryFilter,
  } from "@tetraboard/protocol";
  import type { AccountState } from "./selection.ts";
  import type { Records } from "./records.svelte.ts";
  import AccountTabs from "./AccountTabs.svelte";
  import MatchHistoryCard from "../matches/MatchHistoryCard.svelte";
  import Card from "../ui/Card.svelte";
  import Button from "../ui/Button.svelte";
  let {
    game,
    mode,
    owner,
    navState,
    update,
    records,
  }: {
    game: GameId;
    mode: RoomMode;
    owner: string;
    navState: AccountState;
    update: (changes: AccountState) => void;
    records: Records;
  } = $props();
  const items = [
    { value: "all", label: "すべて" },
    { value: "rated", label: "レート戦" },
    { value: "human", label: "対人戦" },
    { value: "cpu", label: "CPU戦" },
  ] as const;
  const saved = $derived(navState.accountHistoryFilter);
  const filter = $derived(
    owner && saved?.owner === owner
      ? (matchHistoryFilterSchema.safeParse(saved.value).data ?? "all")
      : "all",
  );
  function change(value: MatchHistoryFilter) {
    update({ accountHistoryFilter: { owner, value } });
  }
  $effect(() => {
    if (owner && saved && saved.owner !== owner) untrack(() => change("all"));
  });
  const history = $derived(records.historyFor(game, mode, filter));
  const unsupported = $derived(
    filter === "rated" && (!isRatedMatchmakingGame(game) || mode === "doubles"),
  );
  $effect(() => {
    const current = history;
    untrack(() => void current.load());
  });
</script>

<Card wrapContent={false}>
  <div class="flex items-center justify-between gap-2">
    <h2 class="text-lg font-bold">棋譜</h2>
    <Button
      appearance="quiet"
      size="compact"
      disabled={!!history.pending || (!history.data && !history.error)}
      pending={history.pending === "refresh"}
      onclick={() => history.load("refresh")}
    >
      更新
    </Button>
  </div>
  <AccountTabs {items} value={filter} onchange={change} label="棋譜の絞り込み" filter>
    {#if !history.data && !history.error}<p role="status" class="text-sm text-muted">
        対局履歴を読み込んでいます…
      </p>{/if}
    {#each history.data?.matches ?? [] as match (match.id)}
      <MatchHistoryCard {match} to="/account/matches/{match.id}" />
    {/each}
    {#if history.error}
      <div class="flex flex-col items-start gap-2">
        <p role="alert" class="text-sm text-danger">
          {history.error === "more"
            ? "続きの対局履歴を取得できませんでした。"
            : "対局履歴を取得できませんでした。"}
        </p>
        <Button
          size="compact"
          appearance="secondary"
          disabled={!!history.pending}
          pending={history.pending === "retry"}
          onclick={() => history.load("retry")}
        >
          再試行
        </Button>
      </div>
    {:else if history.data?.nextCursor}
      <Button
        size="compact"
        appearance="secondary"
        disabled={!!history.pending}
        pending={history.pending === "more"}
        onclick={() => history.load("more")}
      >
        もっと見る
      </Button>
    {:else if !history.pending && history.data?.matches.length === 0}
      <p class="text-sm text-muted">
        {unsupported
          ? "このゲーム・モードにはレート戦がありません。"
          : filter === "all"
            ? "まだ対局履歴がありません。"
            : "この条件に一致する棋譜はありません。"}
      </p>
    {/if}
  </AccountTabs>
</Card>
