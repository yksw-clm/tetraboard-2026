<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import { session as account } from "#lib/client/session.svelte.ts";
  import { roomSounds, useSoundEffects } from "#lib/client/roomSounds.ts";
  import { PracticeSession } from "#lib/practice/practiceSession.svelte.ts";
  import type { LobbyPracticeEntry } from "#lib/practice/practicePreferences.ts";
  import { practiceBoardMotion, practiceRoom } from "#lib/practice/practicePresentation.ts";
  import {
    fourReversiPractice,
    fourReversiPracticeStorage,
  } from "#lib/practice/fourReversiPracticeGame.ts";
  import { createFourReversiCpuClient } from "#lib/practice/fourReversiCpuClient.ts";
  import { replayFrames } from "#lib/replay/replayFrames.ts";
  import PracticeRoomShell from "./PracticeRoomShell.svelte";
  import PracticeLoading from "./PracticeLoading.svelte";
  import FourStoneRoomBoard from "../room/FourStoneRoomBoard.svelte";
  import Board from "#lib/board/reversi/FourReversiBoard.svelte";
  import { getLegalMoves } from "@tetraboard/four-reversi";
  let { resume, options }: { resume: boolean; options: LobbyPracticeEntry | null } = $props();
  useSoundEffects();
  const session = untrack(
    () =>
      new PracticeSession(
        { resume, ...options, play: (sounds) => roomSounds.play(sounds) },
        fourReversiPractice,
        fourReversiPracticeStorage,
        createFourReversiCpuClient,
      ),
  );
  onDestroy(() => session.dispose());
  const match = $derived(session.match);
  const { room, registered } = $derived(
    practiceRoom(
      match,
      account.current.status === "signed-in" ? account.current.user : null,
      fourReversiPractice.toRoomView,
    ),
  );
  const frames = $derived(room?.lastRound ? replayFrames(room.lastRound) : []);
</script>

{#if match && room}
  {#key match.id}
    <PracticeRoomShell {room} {registered} {session} {frames} {match}>
      {#snippet board(index)}
        {@const frame = frames[index] ?? null}
        <FourStoneRoomBoard {room} selfPlayerId={match.players[match.humanSide]}>
          <Board
            game={frame?.game ?? match.state}
            motion={practiceBoardMotion(match, { frame, index, frames })}
            canPlay={session.canPlay && !frame}
            label="四人リバーシの盤面"
            legalMoves={session.canPlay ? getLegalMoves(match.state) : []}
            onPlaceStone={(position) => session.handleAction({ type: "placeStone", position })}
          />
        </FourStoneRoomBoard>
      {/snippet}
    </PracticeRoomShell>
  {/key}
{:else}
  <PracticeLoading game="four-reversi" restoring />
{/if}
