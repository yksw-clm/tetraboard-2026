<script lang="ts">
  import { untrack, type Snippet } from "svelte";
  import { beforeNavigate, goto } from "$app/navigation";
  import {
    cpuDisplayName,
    type GomokuRoom,
    type ReversiRoom,
    type RoomMode,
  } from "@tetraboard/protocol";
  import { gameCatalog } from "@tetraboard/protocol/games";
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
  import { stoneResult } from "../room/stoneResult.ts";
  import PracticeBoardNotice from "./PracticeBoardNotice.svelte";

  type Level = 1 | 2;
  type Session = {
    canPlay: boolean;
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
  }: {
    room: GomokuRoom | ReversiRoom;
    registered: boolean;
    session: Session;
    match: { level: Level; mode: RoomMode };
    board: Snippet<[number]>;
    frames: readonly { label: string }[];
  } = $props();
  const game = $derived(room.settings.game);
  const theme = $derived(gameThemes[game]);
  const lobbyPath = $derived(gameCatalog[game].lobbyPath);
  const playing = $derived(room.status === "playing");
  const turn = $derived(
    room.status === "playing" ? room.players.find((p) => p.color === room.game?.turn) : undefined,
  );
  const turnName = $derived(
    turn?.kind === "cpu" ? (cpuDisplayName(turn) ?? "CPU Lv" + turn.level) : turn?.name,
  );
  let index = $derived(frames.length - 1);
  let dismissed = $state(false);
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
  }
  function confirm() {
    if (dialog === "restart") session.start(nextLevel, match.mode, "restart");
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
    <CpuLevelSelector label="次の対局のCPUレベル" bind:level={nextLevel} />
  </div>
{/snippet}
{#snippet mobileReplay()}
  <ReplayCard {frames} bind:index />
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
  <RoomLayout compactDesktop statusBelowBoard showChatTab={false} myTurn={session.canPlay}>
    {#snippet board()}{@render renderBoard(index)}{/snippet}
    {#snippet status(desktop)}
      <RoomStatusView
        turn={turnName !== undefined ? { name: turnName, self: session.canPlay } : undefined}
        message={playing ? undefined : "終局"}
        replay={!desktop && frames.length ? mobileReplay : undefined}
      >
        {#if room.lastRound}
          <Button size="compact" appearance="secondary" onclick={() => (dismissed = false)}>
            対局結果
          </Button>
        {/if}
        {#if playing}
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
              dialog = "restart";
            }}
          >
            やり直す
          </Button>
        {/if}
      </RoomStatusView>
    {/snippet}
    {#snippet replay()}{#if frames.length}<ReplayCard {frames} bind:index footer />{/if}{/snippet}
    {#snippet overlay()}<PracticeBoardNotice
        failure={session.cpuFailure}
        retry={() => session.retryCpu()}
      />{/snippet}
    {#snippet chat()}<Card compact wrapContent={false} class="flex h-full flex-col">
        <h2 class="text-base font-bold">チャット</h2>
        <p class="text-xs text-muted">練習対局ではチャットを使えません。</p>
      </Card>{/snippet}
    {#snippet info()}
      <RoomInfo heading="練習対局" settings={room.settings} localCpuLevel={match.level}>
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
  {:else if room.lastRound && !dismissed}
    <Modal open compact {theme} title="対局結果" onclose={() => (dismissed = true)}>
      <GameResult {game} {...stoneResult(room.lastRound, false)} />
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
          onclick={() => session.start(nextLevel, match.mode, "rematch")}
        >
          もう一局
        </Button>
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
