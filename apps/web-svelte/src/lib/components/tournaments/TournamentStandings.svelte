<script lang="ts">
  import Card from "../ui/Card.svelte";
  import Button from "../ui/Button.svelte";
  import {
    getTournamentSettings,
    tournamentStandingsSchema,
    type TournamentDetail,
  } from "@tetraboard/protocol";
  import StandingRow from "./StandingRow.svelte";
  import { request } from "./tournamentApi.ts";
  import { poll } from "./poll.ts";
  let { detail }: { detail: TournamentDetail } = $props();
  const game = $derived(getTournamentSettings(detail.tournament).game);
  let showAll = $state(false);
  let all = $state.raw<ReturnType<typeof tournamentStandingsSchema.parse>>();
  let error = $state<string>();
  let loading = $state(false);
  let pageCount = 1;
  let current: AbortController | undefined;
  async function read(more = false) {
    if (current || (more && !all?.nextCursor)) return;
    const controller = new AbortController();
    current = controller;
    loading = more;
    try {
      let cursor = more ? all?.nextCursor : null;
      const standings = more && all ? [...all.standings] : [];
      for (let i = 1; ; i++) {
        const params = new URLSearchParams({ all: "1", includeProfiles: "1" });
        if (cursor) params.set("cursor", cursor);
        const page = tournamentStandingsSchema.parse(
          await request(`/${detail.tournament.id}/standings?${params}`, controller.signal),
        );
        if (controller.signal.aborted) return;
        standings.push(...page.standings);
        cursor = page.nextCursor;
        if (more || !cursor || i >= pageCount) {
          all = { ...page, standings };
          if (more) pageCount++;
          error = undefined;
          break;
        }
      }
    } catch {
      if (!controller.signal.aborted)
        error = more ? "続きの順位を取得できませんでした。" : "全順位を取得できませんでした。";
    } finally {
      if (current === controller) {
        current = undefined;
        loading = false;
      }
    }
  }
  $effect(() => {
    if (!showAll) return;
    const stop = poll(read);
    return () => {
      stop();
      current?.abort();
      current = undefined;
      loading = false;
    };
  });
  const rows = $derived(showAll ? (all?.standings ?? []) : detail.standings);
  const self = $derived(showAll ? all?.self : detail.self);
  const separateSelf = $derived(
    self &&
      !rows.some(
        (row) =>
          row.self ||
          (row.profileId && row.profileId === self.profileId) ||
          (row.username !== null && row.username === self.username),
      ),
  );
  const hasGames = $derived(rows.some((row) => row.games > 0));
  const finished = $derived(detail.tournament.status === "finished");
</script>

<Card wrapContent={false} class="@container min-w-0 gap-3 p-4! [@media(max-width:400px)]:p-3!">
  <div class="flex flex-wrap items-center justify-between gap-2">
    <div>
      <h2 class="text-lg font-bold">{finished ? "最終順位" : "順位表"}</h2>
      {#if finished}
        <p class="mt-1 text-xs text-muted">すべての対象対局の結果が確定しました。</p>
      {/if}
    </div>
    <span class="text-xs text-muted">{showAll ? "全参加者" : "上位5位とあなたの成績"}</span>
  </div>
  {#if error}
    <p role="alert" class="text-sm text-danger">
      {error}
      <Button appearance="quiet" size="compact" onclick={() => void read()}>再試行</Button>
    </p>
  {/if}
  {#if showAll && !all && !error}
    <p role="status" class="text-sm text-muted">全順位を読み込んでいます…</p>
  {/if}
  <div class={`flex flex-col gap-3 ${showAll ? "" : "min-h-60"}`}>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex (順位表を横にスクロールできます。) -->
    <div class="overflow-x-auto" role="region" aria-label="大会順位表" tabindex={0}>
      <table
        class="w-full border-collapse text-left text-xs [@media(min-width:768px)]:min-w-[560px]"
      >
        <caption class="sr-only">
          大会順位と成績。勝ち点、{game === "four-shogi" ? "撃破数、" : ""}
          平均順位の順に順位を決定します。
        </caption>
        <thead class="border-b border-solid border-line text-[11px] text-muted">
          <tr>
            <th scope="col" class="py-2 pr-1.5 font-medium whitespace-nowrap"> 順位 </th>
            <th
              scope="col"
              class="py-2 pr-1.5 font-medium whitespace-nowrap [@media(min-width:768px)]:w-[calc(10em+30px)]"
            >
              プレイヤー
            </th>
            {#each ["勝ち点", "対局数", "優勝数", "2位数", "3位数", "4位数", "撃破数", "平均順位"].filter((label) => game === "four-shogi" || label !== "撃破数") as label}
              <th
                scope="col"
                class={`px-1 py-2 text-right font-medium whitespace-nowrap [@media(max-width:400px)]:px-0.5 ${label === "勝ち点" ? "" : "[@media(max-width:767px)]:hidden"}`}
              >
                {label}
              </th>
            {/each}
            <th scope="col" class="[@media(min-width:768px)]:hidden">
              <span class="sr-only">成績詳細</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {#if !hasGames && (!showAll || all)}
            <tr>
              <td colspan={game === "four-shogi" ? 11 : 10} class="p-0">
                <p
                  class={`sticky left-0 flex w-[100cqw] max-w-full items-center justify-center rounded-control bg-surface-muted p-5 text-center text-sm text-muted ${showAll ? "" : "min-h-60"}`}
                >
                  {finished
                    ? "有効対局がなかったため、今回は対局不成立となりました。表彰はありません。"
                    : "まだ対局結果はありません。最初の対局が終了すると、順位が表示されます。"}
                </p>
              </td>
            </tr>
          {/if}
          {#each rows as row, index (row.profileId ?? row.username ?? index)}
            <StandingRow {row} {game} />
          {/each}
          {#if self && separateSelf}
            <tr>
              <td
                colspan={game === "four-shogi" ? 11 : 10}
                class="py-2 text-center text-xs text-muted"
              >
                ⋯
              </td>
            </tr>
            <StandingRow row={self} {game} />
          {/if}
        </tbody>
      </table>
    </div>
  </div>
  <div class="flex justify-center gap-2">
    <Button appearance="quiet" size="compact" onclick={() => (showAll = !showAll)}>
      {showAll ? "上位5位に戻る" : "全員を見る"}
    </Button>
    {#if showAll && all?.nextCursor}
      <Button
        appearance="secondary"
        size="compact"
        pending={loading}
        disabled={loading}
        onclick={() => void read(true)}
      >
        もっと見る
      </Button>
    {/if}
  </div>
</Card>
