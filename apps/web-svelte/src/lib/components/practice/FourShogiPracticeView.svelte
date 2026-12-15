<script lang="ts">
  import { onDestroy, onMount, untrack, type Snippet } from "svelte";
  import { session as account } from "#lib/client/session.svelte.ts";
  import { roomSounds, useSoundEffects } from "#lib/client/roomSounds.ts";
  import { PracticeSession } from "#lib/practice/practiceSession.svelte.ts";
  import type { LobbyPracticeEntry } from "#lib/practice/practicePreferences.ts";
  import { practiceBoardMotion, practiceRoom } from "#lib/practice/practicePresentation.ts";
  import { fourShogiPractice } from "#lib/practice/fourShogiPracticeGame.ts";
  import { createFourShogiCpuClient } from "#lib/practice/fourShogiCpuClient.ts";
  import * as fourShogiPracticeStorage from "#lib/practice/fourShogiPracticeStorage.ts";
  import { practiceReplay } from "./practiceReplay.svelte.ts";
  import GameResult from "../room/GameResult.svelte";
  import { fourShogiResult as result } from "../room/fourShogiResult.ts";
  import ShogiRoomAppearance from "../room/ShogiRoomAppearance.svelte";
  import FourShogiRoomBoard from "../room/FourShogiRoomBoard.svelte";
  import { shogiKnockoutTargets } from "../room/shogiKnockoutTargets.ts";
  import Button from "../ui/Button.svelte";
  import PracticeRoomShell from "./PracticeRoomShell.svelte";
  import PracticeLoading from "./PracticeLoading.svelte";
  let {
    resume,
    options,
    loadTutorial = () => import("./FourShogiTutorialView.svelte"),
  }: {
    loadTutorial?: () => Promise<typeof import("./FourShogiTutorialView.svelte")>;
    resume: boolean;
    options: LobbyPracticeEntry | null;
  } = $props();
  useSoundEffects();
  const session = untrack(
    () =>
      new PracticeSession(
        { resume, ...options, play: (sounds) => roomSounds.play(sounds) },
        fourShogiPractice,
        fourShogiPracticeStorage,
        createFourShogiCpuClient,
      ),
  );
  onDestroy(() => session.dispose());
  const match = $derived(session.match);
  const { room, registered } = $derived(
    practiceRoom(
      match,
      account.current.status === "signed-in" ? account.current.user : null,
      fourShogiPractice.toRoomView,
    ),
  );
  const replay = practiceReplay(
    () => match,
    async (finished, signal) => {
      const { buildPracticeReplay } = await import("#lib/practice/fourShogiPracticeReplay.ts");
      signal.throwIfAborted();
      return buildPracticeReplay(finished, signal);
    },
  );
  const frames = $derived(replay.frames);
  type Source = "auto" | "button";
  let tutorial = $state.raw<{
    source: Source;
    View: typeof import("./FourShogiTutorialView.svelte").default;
  }>();
  let loadFailed = $state(false);
  let disposed = false;
  async function begin(source: Source) {
    loadFailed = false;
    try {
      const { default: View } = await loadTutorial();
      if (!disposed) tutorial = { source, View };
    } catch {
      if (!disposed) loadFailed = true;
    }
  }
  onMount(() => {
    try {
      if (localStorage.getItem("tetraboard:four-shogi-tutorial:seen") === null) void begin("auto");
    } catch {
      // 保存領域を読めない場合はボタンから開始できます。
    }
    return () => {
      disposed = true;
    };
  });
</script>

{#if match && room}
  {#key match.id}
    {#snippet shell(content?: { board: Snippet; panel: Snippet })}
      <PracticeRoomShell tutorial={content}
        {room}
        {registered}
        {session}
        {frames}
        {match}
        inCheck={room.status === "playing" && room.checkState[room.game.turn]}
        replayStatus={replay.status}
      >
        {#snippet shogiResult()}
          {#if room.lastRound}
            <GameResult
              knockoutStatus={replay.status}
              game="four-shogi"
              {...result(room.lastRound, shogiKnockoutTargets(frames))}
            />
          {/if}
        {/snippet}
        {#snippet turnActions()}
          <Button size="compact" appearance="secondary" onclick={() => begin("button")}>遊び方</Button>
          {#if loadFailed}
            <span role="alert">遊び方を読み込めませんでした。再読み込みしてお試しください。</span>
          {/if}
        {/snippet}
        {#snippet board(index)}
          {@const frame = frames[index] ?? null}
          <FourShogiRoomBoard
            {room}
            viewerSide={match.humanSide}
            eliminatedHands={match.eliminatedHands}
            {frame}
            {index}
            motion={practiceBoardMotion(match, { frame, index, frames })}
            canPlay={session.canPlay}
            onAction={(action) => session.handleAction(action)}
          />
        {/snippet}
      </PracticeRoomShell>
    {/snippet}
    <ShogiRoomAppearance standard={false}>
      {#if tutorial}
        <tutorial.View source={tutorial.source} onExit={() => (tutorial = undefined)} children={shell}/>
      {:else}
        {@render shell()}
      {/if}
    </ShogiRoomAppearance>
  {/key}
{:else}
  <PracticeLoading game="four-shogi" restoring />
{/if}
