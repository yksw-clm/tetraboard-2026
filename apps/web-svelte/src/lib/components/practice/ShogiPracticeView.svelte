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
  import { practiceReplay } from "./practiceReplay.svelte.ts";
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
  const replay = practiceReplay(
    () => match,
    async (finished, signal) => {
      const { buildShogiPracticeReplay } = await import("#lib/practice/shogiPracticeReplay.ts");
      signal.throwIfAborted();
      return buildShogiPracticeReplay(finished, signal);
    },
  );
  const frames = $derived(replay.frames);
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
        replayStatus={replay.status}
      >
        {#snippet shogiResult()}
          {#if room.lastRound}<GameResult game="shogi" {...result(room.lastRound)} />{/if}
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
