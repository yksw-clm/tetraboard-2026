<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import { session as account } from "#lib/client/session.svelte.ts";
  import { roomSounds, useSoundEffects } from "#lib/client/roomSounds.ts";
  import { PracticeSession } from "#lib/practice/practiceSession.svelte.ts";
  import type { LobbyPracticeEntry } from "#lib/practice/practicePreferences.ts";
  import { practiceBoardMotion, practiceRoom } from "#lib/practice/practicePresentation.ts";
  import { shogiPractice } from "#lib/practice/shogiPracticeGame.ts";
  import { createShogiCpuClient } from "#lib/practice/shogiCpuClient.ts";
  import { shogiPracticeStorage } from "#lib/practice/shogiPracticeStorage.ts";
  import type { ShogiReplayFrame } from "#lib/replay/standardShogiReplayV1.ts";
  import GameResult from "../room/GameResult.svelte";
  import { shogiResult as result } from "../room/shogiResult.ts";
  import ShogiRoomAppearance from "../room/ShogiRoomAppearance.svelte";
  import ShogiRoomBoard from "../room/ShogiRoomBoard.svelte";
  import ShogiDeclarationDialog from "../room/ShogiDeclarationDialog.svelte";
  import PracticeRoomShell from "./PracticeRoomShell.svelte";
  import PracticeLoading from "./PracticeLoading.svelte";
  let { resume, options }: { resume: boolean; options: LobbyPracticeEntry | null } = $props();
  useSoundEffects();
  const session = untrack(
    () =>
      new PracticeSession(
        { resume, ...options, play: (sounds) => roomSounds.play(sounds) },
        shogiPractice,
        shogiPracticeStorage,
        createShogiCpuClient,
      ),
  );
  onDestroy(() => session.dispose());
  const match = $derived(session.match);
  const { room, registered } = $derived(
    practiceRoom(
      match,
      account.current.status === "signed-in" ? account.current.user : null,
      shogiPractice.toRoomView,
    ),
  );
  let replay = $state.raw<{
    id: string;
    frames: ShogiReplayFrame[];
    error: string | null;
  }>();
  let attempt = $state(0);
  function retry() {
    replay = undefined;
    attempt++;
  }
  $effect(() => {
    const finished = match;
    if (!finished || finished.state.status !== "finished") {
      replay = undefined;
      return;
    }
    void attempt;
    const controller = new AbortController();
    const { signal } = controller;
    void (async () => {
      try {
        const { buildShogiPracticeReplay } = await import("#lib/practice/shogiPracticeReplay.ts");
        signal.throwIfAborted();
        const frames = await buildShogiPracticeReplay(finished, signal);
        if (!signal.aborted) replay = { id: finished.id, frames, error: null };
      } catch {
        if (!signal.aborted)
          replay = {
            id: finished.id,
            frames: [],
            error: "棋譜を取得できませんでした。再度お試しください。",
          };
      }
    })();
    return () => controller.abort();
  });
  const loaded = $derived(replay?.id === match?.id ? replay : undefined);
  const frames = $derived(loaded?.frames ?? []);
</script>

{#if match && room}
  {#key match.id}
    <ShogiRoomAppearance standard>
      <PracticeRoomShell
        {room}
        {registered}
        {session}
        {frames}
        {match}
        inCheck={room.status === "playing" && room.checkState[room.game.turn]}
        replayStatus={{ loading: !!room.lastRound && !loaded, error: loaded?.error ?? null, retry }}
      >
        {#snippet shogiResult(round)}
          <GameResult game="shogi" {...result(round)} />
        {/snippet}
        {#snippet turnActions()}
          <ShogiDeclarationDialog
            canPlay={session.canPlay}
            moveNumber={match.state.moveNumber}
            onDeclare={() => session.handleAction({ type: "declaration" })}
          />
        {/snippet}
        {#snippet board(index)}
          {@const frame = frames[index] ?? null}
          <ShogiRoomBoard
            {room}
            viewerSide={match.humanSide}
            {frame}
            {index}
            motion={practiceBoardMotion(match, { frame, index, frames })}
            canPlay={session.canPlay}
            onAction={(action) => session.handleAction(action)}
          />
        {/snippet}
      </PracticeRoomShell>
    </ShogiRoomAppearance>
  {/key}
{:else}
  <PracticeLoading game="shogi" restoring />
{/if}
