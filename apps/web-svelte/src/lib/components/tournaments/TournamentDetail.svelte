<script lang="ts">
  import { goto } from "$app/navigation";
  import { gameCatalog } from "@tetraboard/protocol/games";
  import {
    tournamentDate,
    type TournamentPageInfo,
  } from "@tetraboard/protocol/tournament-pages";
  import {
    getTournamentSettings,
    tournamentDetailSchema,
    tournamentSettingsDescription,
    tournamentTimeDescription,
    type TournamentDetail,
    type TournamentSettings,
    type TournamentStanding,
  } from "@tetraboard/protocol";
  import { appThemeClasses, gameThemes } from "#lib/appTheme.ts";
  import { session, loadSession } from "#lib/client/session.svelte.ts";
  import { provideProfiles } from "../players/profiles.svelte.ts";
  import SiteFooter from "../SiteFooter.svelte";
  import Button from "../ui/Button.svelte";
  import Card from "../ui/Card.svelte";
  import Icon from "../ui/Icon.svelte";
  import TournamentRooms from "./TournamentRooms.svelte";
  import TournamentStatus from "./TournamentStatus.svelte";
  import TournamentRules from "./TournamentRules.svelte";
  import TournamentStandings from "./TournamentStandings.svelte";
  import TournamentPlayer from "./TournamentPlayer.svelte";
  import { tournamentRemaining, tournamentPoints } from "./tournamentPresentation.ts";
  import { request } from "./tournamentApi.ts";
  import { poll } from "./poll.ts";
  let {
    id,
    initialGame = "four-shogi",
    onUpdate,
  }: {
    id: number;
    initialGame?: TournamentSettings["game"];
    onUpdate: (value: TournamentPageInfo) => void;
  } = $props();
  provideProfiles();
  let detail = $state.raw<TournamentDetail>();
  let error = $state<string>();
  const viewer = $derived(
    session.current.status === "signed-in"
      ? (session.current.user.profileId ??
          session.current.user.username ??
          session.current.user.entryRef)
      : null,
  );
  const game = $derived(detail ? getTournamentSettings(detail.tournament).game : initialGame);
  const lobbyPath = $derived(gameCatalog[game].lobbyPath);
  let current: AbortController | undefined;
  async function refresh() {
    current?.abort();
    const controller = new AbortController();
    current = controller;
    try {
      const result = tournamentDetailSchema.safeParse(
        await request(`/${id}?includeProfiles=1`, controller.signal),
      );
      if (controller.signal.aborted) return;
      if (!result.success)
        throw new Error("大会情報の応答を確認できません。もう一度お試しください。");
      detail = result.data;
      error = undefined;
      onUpdate({ ...detail.tournament, game: getTournamentSettings(detail.tournament).game });
    } catch (e) {
      if (!controller.signal.aborted)
        error = e instanceof Error ? e.message : "大会を取得できませんでした。";
    } finally {
      if (current === controller) current = undefined;
    }
  }
  $effect(() => {
    void viewer;
    detail = undefined;
    error = undefined;
    const stop = poll(() => {
      if (!current) void refresh();
    });
    return () => {
      stop();
      current?.abort();
      current = undefined;
    };
  });
</script>

{#snippet personal(
  row: TournamentStanding | null,
  game: TournamentSettings["game"],
  finished: boolean,
)}
  {#if row}
    {@const stats = [
      [finished ? "最終順位" : "現在の順位", row.rank ? `${row.rank}位` : "未対局"],
      ["勝ち点", `${tournamentPoints(row.pointsUnits)}点`],
      ["対局数", `${row.games}局`],
      ["撃破数", `${row.knockouts}人`],
    ].filter(([label]) => game === "four-shogi" || label !== "撃破数")}
    <Card wrapContent={false} class="@container gap-4 border-lobby-play-line! bg-[#fffdf7]!">
      <h2 class="flex items-center gap-2 text-sm font-bold">
        <TournamentPlayer {row} {game} avatarOnly />
        {row.name}さんの{finished ? "最終成績" : "大会成績"}
      </h2>
      <dl class="grid grid-cols-2 gap-4 @min-[480px]:grid-cols-4">
        {#each stats as [label, value]}
          <div>
            <dt class="text-xs text-muted">{label}</dt>
            <dd class="mt-1 text-xl font-bold tabular-nums">{value}</dd>
          </div>
        {/each}
      </dl>
    </Card>
  {/if}
{/snippet}
<div
  class={[
    appThemeClasses[gameThemes[game]],
    "lobby-background min-h-[calc(100dvh-69px)] text-[15px] leading-[1.6] text-ink",
  ]}
>
  <main
    class="mx-auto max-w-[1148px] px-6 [@media(max-width:650px)]:px-5 flex flex-col gap-5 py-6 max-sm:gap-4"
  >
    <Button onclick={() => void goto(lobbyPath)} appearance="quiet" class="self-start px-0!">
      <Icon name="arrow" class="rotate-180" />{gameCatalog[game].name}ロビーへ
    </Button>
    {#if session.current.status === "error"}
      <p role="alert" class="text-sm text-danger">
        ログイン状態を確認できません。再試行してください。<Button
          appearance="quiet"
          size="compact"
          onclick={() => void loadSession()}
        >
          ログイン状態を再確認
        </Button>
      </p>
    {/if}
    {#if error}
      <p role="alert" class="text-sm text-danger">
        {error}<Button appearance="quiet" size="compact" onclick={() => void refresh()}>
          再取得
        </Button>
      </p>
    {/if}
    {#if detail}
      {@const tournament = detail.tournament}
      {@const settings = getTournamentSettings(tournament)}
      <Card wrapContent={false} class="gap-5 p-6! max-sm:p-5!">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <TournamentStatus stage={tournament.status} {game} />
          <span class="text-xs text-muted">大会 #{tournament.id}</span>
        </div>
        <div class="grid items-center gap-5 md:grid-cols-[minmax(0,1fr)_auto]">
          <div class="min-w-0">
            <h1 class="text-[28px] leading-[1.5] wrap-anywhere max-sm:text-[23px]">
              {tournament.name}
            </h1>
            <p class="mt-2 text-sm text-muted">
              {tournamentSettingsDescription(settings)}
            </p>
            <p class="mt-2 flex items-center gap-2 text-sm text-muted">
              <Icon name="clock" class="size-4" />
              <span>
                {tournamentDate(tournament.startsAtMs, tournament.endsAtMs, {
                  showTimeZone: false,
                })}
              </span>
            </p>
          </div>
          <div class="flex flex-col items-start gap-3 text-left md:items-end md:text-right">
            <p
              class="flex flex-wrap items-baseline justify-start gap-x-1 text-sm text-muted md:justify-end"
            >
              {#if tournament.status === "active" || tournament.status === "upcoming"}
                <span>現在</span>
              {/if}
              <strong class="text-[36px] leading-none font-bold text-ink tabular-nums">
                {tournament.entryCount}
              </strong>
              <span>
                {tournament.status === "active"
                  ? "人が参加中"
                  : tournament.status === "upcoming"
                    ? "人がエントリー中"
                    : "人がエントリー"}
              </span>
            </p>
          </div>
        </div>
        <div
          class="flex flex-wrap gap-x-5 gap-y-2 border-t border-solid border-line pt-4 text-xs text-muted"
        >
          <span class="flex items-center gap-1.5">
            <Icon name="users" class="size-4" />
            ランダムマッチ
          </span>
          <span>{tournamentTimeDescription(settings)}</span>
          <span>途中参加OK</span>
        </div>
        {#if tournament.description}
          <p
            class="whitespace-pre-wrap wrap-anywhere text-sm leading-relaxed text-ink-secondary"
          >
            {tournament.description}
          </p>
        {/if}
      </Card>
      <div
        role="status"
        class="rounded-panel border border-solid border-lobby-play-line bg-surface-muted px-5 py-4"
      >
        <p class="text-sm font-bold text-brand">
          {tournament.status === "upcoming"
            ? `${new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", month: "long", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit" }).format(tournament.startsAtMs)} 開始`
            : tournament.status === "active"
              ? `大会開催中 · ${tournamentRemaining(tournament)}`
              : tournament.status === "settling"
                ? `進行中${tournament.playingCount}局・保存待ち${tournament.pendingCount}局の完了を待っています`
                : tournament.completedCount
                  ? "大会が終了しました。ご参加ありがとうございました！"
                  : "今回は対局不成立となりました"}
        </p>
        <p class="mt-1 text-sm leading-relaxed text-ink-secondary">
          {tournament.status === "upcoming"
            ? "開催前です。エントリーは参加予約です。開始後、このページから対局できます。途中からでも参加できます。"
            : tournament.status === "active"
              ? `現在${tournament.playingCount}局が対局中です。`
              : tournament.status === "settling"
                ? "大会の対局開始受付は終了しました。すべての結果がそろうまで順位は暫定です。"
                : tournament.completedCount
                  ? "すべての対象対局の結果が確定しました。大会の結果は、いつでもこのページで確認できます。"
                  : "有効対局がなかったため、表彰はありません。"}
        </p>
      </div>
      {#if tournament.status === "active" || tournament.status === "settling"}
        <div class="grid items-start gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <div class="flex min-w-0 flex-col gap-5">
            {@render personal(detail.self, game, false)}
          </div>
          <TournamentStandings {detail} />
        </div>
        <TournamentRooms tournamentId={tournament.id} {game} />
      {/if}
      {#if tournament.status === "finished"}
        {#if tournament.completedCount}
          {@const winners = detail.standings.filter((row) => row.rank === 1 || row.rank === 2)}
          {@const tied = winners.filter((row) => row.rank === 1).length > 1}
          <section aria-label="大会の表彰" class="grid gap-4 sm:grid-cols-2">
            {#each winners as row}
              <Card
                wrapContent={false}
                class={`items-center gap-3 py-6! text-center ${row.rank === 1 ? "border-[#dfbd62]! bg-linear-to-br from-[#fffbeb] to-[#fff2c9]" : "bg-[#f9faf9]!"}`}
              >
                <Icon name="crown" class="size-8 text-brand" />
                <span class="text-xs font-bold tracking-widest text-muted">
                  {row.rank === 1 ? (tied ? "同率優勝" : "優勝") : "準優勝"}
                </span>
                <div class="text-xl">
                  <TournamentPlayer {row} large {game} />
                </div>
                <p class="text-sm text-muted">
                  <strong class="text-ink">{tournamentPoints(row.pointsUnits)}点</strong> ·
                  {row.games}局
                  {game === "four-shogi" ? ` · ${row.knockouts}撃破` : ""}
                </p>
              </Card>
            {/each}
          </section>
        {/if}
        {@render personal(detail.self, game, true)}
        <TournamentStandings {detail} />
      {/if}
      <TournamentRules description={tournament.rulesDescription} {settings} />

      {#if tournament.status === "finished"}
        <Card wrapContent={false} class="items-start gap-2">
          <h2 class="text-base font-bold">また、四人将棋で会いましょう。</h2>
          <p class="text-sm text-muted">
            {detail.nextTournament
              ? `次回：${detail.nextTournament.name} · ${tournamentDate(detail.nextTournament.startsAtMs, detail.nextTournament.endsAtMs)}`
              : "次回の大会は、開催が決まり次第ロビーでお知らせします。"}
          </p>
          {#if detail.nextTournament}
            <Button href={`/tournaments/${detail.nextTournament.id}`}>次回大会の詳細へ</Button>
          {/if}
          <Button href={lobbyPath} class="mt-2">
            {gameCatalog[game].name}ロビーへ
            <Icon name="arrow" class="size-4" />
          </Button>
        </Card>
      {/if}
    {:else if !error}
      <p role="status">大会を読み込んでいます…</p>
    {/if}
    <SiteFooter />
  </main>
</div>
