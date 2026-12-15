<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import { session as account } from "#lib/client/session.svelte.ts";
  import { roomSounds, useSoundEffects } from "#lib/client/roomSounds.ts";
  import { PracticeSession } from "#lib/practice/practiceSession.svelte.ts";
  import type { LobbyPracticeEntry } from "#lib/practice/practicePreferences.ts";
  import { practiceBoardMotion, practiceRoom } from "#lib/practice/practicePresentation.ts";
  import {
    fourGomokuPractice,
    fourGomokuPracticeStorage,
  } from "#lib/practice/fourGomokuPracticeGame.ts";
  import { createFourGomokuCpuClient } from "#lib/practice/fourGomokuCpuClient.ts";
  import { fourGomokuReplayFrames } from "#lib/replay/fourGomokuReplay.ts";
  import PracticeRoomShell from "./PracticeRoomShell.svelte";
  import PracticeLoading from "./PracticeLoading.svelte";
  import FourStoneRoomBoard from "../room/FourStoneRoomBoard.svelte";
  import Board from "#lib/board/gomoku/GomokuBoard.svelte";
  let { resume, options }: { resume: boolean; options: LobbyPracticeEntry | null } = $props();
  useSoundEffects();
  const session = untrack(
    () =>
      new PracticeSession(
        { resume, ...options, play: (sounds) => roomSounds.play(sounds) },
        fourGomokuPractice,
        fourGomokuPracticeStorage,
        createFourGomokuCpuClient,
      ),
  );
  onDestroy(() => session.dispose());
  const match = $derived(session.match);
  const { room, registered } = $derived(
    practiceRoom(
      match,
      account.current.status === "signed-in" ? account.current.user : null,
      fourGomokuPractice.toRoomView,
    ),
  );
  const frames = $derived(room?.lastRound ? fourGomokuReplayFrames(room.lastRound) : []);
</script>

{#if match && room}
  {#key match.id}
    <PracticeRoomShell {room} {registered} {session} {frames} {match}>
      {#snippet board(index)}
        {@const frame = frames[index] ?? null}
        <FourStoneRoomBoard {room} selfPlayerId={match.players[match.humanSide]}>
          <Board
            label="四人五目並べの盤面"
            game={frame?.game ?? match.state}
            motion={practiceBoardMotion(match, { frame, index, frames })}
            canPlay={session.canPlay && !frame}
            onPlaceStone={(position) => session.handleAction({ type: "placeStone", position })}
          />
        </FourStoneRoomBoard>
      {/snippet}
    </PracticeRoomShell>
  {/key}
{:else}
  <PracticeLoading game="four-gomoku" restoring />
{/if}
