<script lang="ts">
  import { untrack, type Snippet } from "svelte";
  import { beforeNavigate, goto } from "$app/navigation";
  import {
    cpuDisplayName,
    type FourGomokuRoom,
    type FourReversiRoom,
    type FourShogiRoom,
    type GomokuRoom,
    type ReversiRoom,
    type RoomMode,
    type ShogiRoom,
  } from "@tetraboard/protocol";
  import { gameCapacity, gameCatalog } from "@tetraboard/protocol/games";
  import { appThemeClasses, gameThemes } from "#lib/appTheme.ts";
  import { followWithState } from "#lib/client/linkState.ts";
  import Button from "../ui/Button.svelte";
  import Icon from "../ui/Icon.svelte";
  import Modal from "../ui/Modal.svelte";
  import Card from "../ui/Card.svelte";
  import CpuLevelSelector from "../room/CpuLevelSelector.svelte";
  import RoomLayout from "../room/RoomLayout.svelte";
  import RoomInfo from "../room/RoomInfo.svelte";
  import RoomStatusView from "../room/RoomStatusView.svelte";
  import ReplayCard from "../room/ReplayCard.svelte";
  import GameResult from "../room/GameResult.svelte";
  import { fourStoneResult } from "../room/fourStoneResult.ts";
  import { stoneResult } from "../room/stoneResult.ts";
  import PracticeBoardNotice from "./PracticeBoardNotice.svelte";

  type Level = 1 | 2;
  type Session = {
    canPlay: boolean;
    finishing: boolean;
    restoreFailed: boolean;
    storageFailed: boolean;
    cpuFailure: "reload" | "retry" | null;
    retryCpu(): void;
    leave(): void;
    handleResignClick(): void;
    start(level: Level, mode: RoomMode, entry: "restart" | "rematch"): void;
  };
  let {
    room,
    registered,
    session,
    match,
    board: renderBoard,
    frames,
    turnActions,
    tutorial,
    shogiResult,
    replayStatus,
    inCheck,
  }: {
    turnActions?: Snippet;
    tutorial?: { board: Snippet; panel: Snippet };
    shogiResult?: Snippet;
    inCheck?: boolean;
    replayStatus?: { loading: boolean; error: string | null; retry(): void };
    room: FourShogiRoom | ShogiRoom | GomokuRoom | ReversiRoom | FourGomokuRoom | FourReversiRoom;
    registered: boolean;
    session: Session;
    match: { level: Level; mode: RoomMode };
    board: Snippet<[number]>;
    frames: readonly { label: string }[];
  } = $props();
  function isFourStoneRound(
    round: NonNullable<typeof room.lastRound>,
  ): round is NonNullable<FourGomokuRoom["lastRound"] | FourReversiRoom["lastRound"]> {
    return !("eventCount" in round) && "mode" in round.game;
  }
  const game = $derived(room.settings.game);
  const theme = $derived(gameThemes[game]);
  const lobbyPath = $derived(gameCatalog[game].lobbyPath);
  const playing = $derived(room.status === "playing");
  const turn = $derived(
    playing && !session.finishing
      ? room.players.find((p) => ("side" in p ? p.side : p.color) === room.game?.turn)
      : undefined,
  );
  const turnName = $derived(
    turn?.kind === "cpu" ? (cpuDisplayName(turn) ?? "CPU Lv" + turn.level) : turn?.name,
  );
  const hasReplay = $derived(frames.length > 0 || replayStatus?.loading || !!replayStatus?.error);
  let index = $derived(frames.length - 1);
  let dismissed = $state(false);
  let nextMode = $state(untrack(() => match.mode));
  let nextLevel = $state(untrack(() => match.level));
  let dialog = $state<"resign" | "restart" | "leave" | null>(null);
  let proceed: (() => void) | undefined;
  let leaving = false;
  beforeNavigate((nav) => {
    if (leaving || !playing || !nav.to || nav.from?.url.pathname === nav.to.url.pathname) return;
    nav.cancel();
    const url = nav.to.url;
    proceed = nav.type === "popstate" ? () => window.history.go(nav.delta) : () => void goto(url);
    dialog = "leave";
  });
  function close() {
    dialog = null;
    proceed = undefined;
    nextLevel = match.level;
    nextMode = match.mode;
  }
  function confirm() {
    if (dialog === "restart") session.start(nextLevel, nextMode, "restart");
    if (dialog === "resign") session.handleResignClick();
    if (dialog === "leave") {
      leaving = true;
      session.leave();
      proceed?.();
    }
    dialog = null;
  }
  function leave() {
    if (!playing) session.leave();
    void goto(lobbyPath);
  }
</script>

{#snippet options()}
  <div class="grid gap-2">
    {#if gameCatalog[game].hasModes}
      <div class="flex rounded-lg bg-surface-muted p-0.5" role="group" aria-label="次の対局のモード">
        {#each (["singles", "doubles"] as const) as mode}
          <Button
            size="compact"
            appearance="quiet"
            pressed={nextMode === mode}
            class="flex-1 aria-pressed:bg-white aria-pressed:text-brand"
            onclick={() => (nextMode = mode)}
          >
            {mode === "singles" ? "シングルス" : "ダブルス"}
          </Button>
        {/each}
      </div>
    {/if}
    <CpuLevelSelector label="次の対局のCPUレベル" bind:level={nextLevel} />
  </div>
{/snippet}
{#snippet mobileReplay()}
  {@render replayCard(false)}
{/snippet}
{#snippet replayCard(footer: boolean)}
  {#if replayStatus?.error}
    <div class="flex items-center gap-2 text-xs" role="alert">
      {replayStatus.error}
      <Button size="compact" onclick={replayStatus.retry}>再試行</Button>
    </div>
  {:else if replayStatus?.loading}
    <p class="text-xs text-muted" role="status">棋譜を読み込んでいます…</p>
  {:else if frames.length}
    <ReplayCard {frames} bind:index {footer} />
  {/if}
{/snippet}
<main
  class={[
    "app-theme",
    appThemeClasses[theme],
    "room-background relative flex flex-col h-dvh overflow-hidden text-ink text-sm leading-normal",
  ]}
>
  {#if session.restoreFailed || session.storageFailed}
    <div class="shrink-0 bg-surface px-2 py-1 text-center text-xs" role="status">
      {#if session.restoreFailed}<p>
          前の対局を続けられなかったため、新しい対局を始めました。
        </p>{/if}
      {#if session.storageFailed}<p>
          このブラウザでは、再読み込みすると対局を続けられません。
        </p>{/if}
    </div>
  {/if}
  <RoomLayout
    compactDesktop
    statusBelowBoard
    showChatTab={false}
    myTurn={!tutorial && session.canPlay}
    mobileBoardStatus={tutorial?.panel}
  >
    {#snippet board()}
      {#if tutorial}{@render tutorial.board()}{:else}{@render renderBoard(index)}{/if}
    {/snippet}
    {#snippet status(desktop)}
      {#if tutorial}
        {#if desktop}{@render tutorial.panel()}{/if}
      {:else}
        <RoomStatusView
          turn={turnName !== undefined ? { name: turnName, self: session.canPlay, inCheck } : undefined}
          message={playing ? undefined : "終局"}
          replay={!desktop && hasReplay ? mobileReplay : undefined}
        >
          {#if room.lastRound}
            <Button size="compact" appearance="secondary" onclick={() => (dismissed = false)}>
              対局結果
            </Button>
          {/if}
          {#if playing && !session.finishing}
            {@render turnActions?.()}
            <Button
              size="compact"
              appearance="danger"
              disabled={!session.canPlay}
              onclick={() => (dialog = "resign")}
            >
              投了
            </Button>
            <Button
              size="compact"
              appearance="secondary"
              onclick={() => {
                nextLevel = match.level;
                nextMode = match.mode;
                dialog = "restart";
              }}
            >
              やり直す
            </Button>
          {/if}
        </RoomStatusView>
      {/if}
    {/snippet}
    {#snippet replay()}{#if !tutorial}{@render replayCard(true)}{/if}{/snippet}
    {#snippet overlay()}{#if !tutorial}<PracticeBoardNotice
        finishing={session.finishing}
        failure={session.cpuFailure}
        retry={() => session.retryCpu()}
      />{/if}{/snippet}
    {#snippet chat()}<Card compact wrapContent={false} class="flex h-full flex-col">
        <h2 class="text-base font-bold">チャット</h2>
        <p class="text-xs text-muted">練習対局ではチャットを使えません。</p>
      </Card>{/snippet}
    {#snippet info()}
      <RoomInfo
        settingsDisabled={session.finishing}
        heading="練習対局"
        settings={room.settings}
        localCpuLevel={match.level}
      >
        <p class="text-xs text-muted">この対局は記録されません。</p>
        <Button size="compact" block appearance="danger" onclick={leave}>
          <Icon name="leave" />退室
        </Button>
      </RoomInfo>
    {/snippet}
  </RoomLayout>
  {#if dialog}
    <Modal
      open
      compact
      {theme}
      title={dialog === "leave"
        ? "退室しますか？"
        : dialog === "resign"
          ? "投了しますか？"
          : "やり直しますか？"}
      onclose={close}
    >
      <p>
        {dialog === "leave"
          ? "退室すると、この対局は終了します。"
          : dialog === "resign"
            ? "投了すると負けになります。"
            : "この対局を終了し、新しい対局を始めます。"}
      </p>
      {#if dialog === "restart"}{@render options()}{/if}
      <div class="mt-4 flex justify-end gap-2">
        <Button size="compact" onclick={close}>キャンセル</Button>
        <Button
          size="compact"
          appearance="danger"
          disabled={dialog === "resign" && !session.canPlay}
          onclick={confirm}
        >
          {dialog === "leave" ? "退室する" : dialog === "resign" ? "投了する" : "やり直す"}
        </Button>
      </div>
    </Modal>
  {:else if !tutorial && room.lastRound && !dismissed}
    <Modal open compact {theme} title="対局結果" onclose={() => (dismissed = true)}>
      {#if "eventCount" in room.lastRound}
        {@render shogiResult?.()}
      {:else}
        <GameResult
          {game}
          {...isFourStoneRound(room.lastRound)
            ? fourStoneResult(room.lastRound)
            : stoneResult(room.lastRound, false)}
        />
      {/if}
      <p class="my-2 text-xs text-muted">
        この対局は記録されていません。ログインしてオンラインで対局すると、戦績とレートが残ります。
        {#if !registered}<Button href="/login" size="compact" appearance="quiet">
            ログイン
          </Button>{/if}
      </p>
      <div class="grid gap-2">
        {@render options()}
        <Button
          size="compact"
          appearance="primary"
          block
          onclick={() => session.start(nextLevel, nextMode, "rematch")}
        >
          もう一局
        </Button>
        {#if gameCapacity(game) === 4}
          {#await import("../tournaments/ResultTournamentCard.svelte") then card}
            <card.default {game} placement="practice_result" />
          {:catch}
            <!-- 大会案内を読み込めなくても結果は表示します。 -->
          {/await}
        {/if}
        <Button
          href={lobbyPath}
          onclick={(event) => followWithState(event, lobbyPath, { roomEntryIntent: "create" })}
          size="compact"
        >
          友達とルームを作る
        </Button>
        <Button href={lobbyPath} size="compact" appearance="quiet">ロビーへ</Button>
      </div>
    </Modal>
  {/if}
</main>
