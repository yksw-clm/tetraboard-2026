<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import { session as account } from "#lib/client/session.svelte.ts";
  import { roomSounds, useSoundEffects } from "#lib/client/roomSounds.ts";
  import { PracticeSession } from "#lib/practice/practiceSession.svelte.ts";
  import type { LobbyPracticeEntry } from "#lib/practice/practicePreferences.ts";
  import { practiceBoardMotion, practiceRoom } from "#lib/practice/practicePresentation.ts";
  import { reversiPractice, reversiPracticeStorage } from "#lib/practice/reversiPracticeGame.ts";
  import { createReversiCpuClient } from "#lib/practice/reversiCpuClient.ts";
  import { reversiReplayFrames } from "#lib/replay/reversiReplay.ts";
  import PracticeRoomShell from "./PracticeRoomShell.svelte";
  import PracticeLoading from "./PracticeLoading.svelte";
  import StoneRoomBoard from "../room/StoneRoomBoard.svelte";
  import Board from "#lib/board/reversi/FourReversiBoard.svelte";
  import { getLegalMoves } from "@tetraboard/reversi";
  let { resume, options }: { resume: boolean; options: LobbyPracticeEntry | null } = $props();
  useSoundEffects();
  const session = untrack(
    () =>
      new PracticeSession(
        { resume, ...options, play: (sounds) => roomSounds.play(sounds) },
        reversiPractice,
        reversiPracticeStorage,
        createReversiCpuClient,
      ),
  );
  onDestroy(() => session.dispose());
  const match = $derived(session.match);
  const { room, registered } = $derived(
    practiceRoom(
      match,
      account.current.status === "signed-in" ? account.current.user : null,
      reversiPractice.toRoomView,
    ),
  );
  const frames = $derived(room?.lastRound ? reversiReplayFrames(room.lastRound) : []);
</script>

{#if match && room}
  {#key match.id}
    <PracticeRoomShell {room} {registered} {session} {frames} {match}>
      {#snippet board(index)}
        {@const frame = frames[index] ?? null}
        <StoneRoomBoard {room} selfPlayerId={match.players[match.humanSide]}>
          <Board
            game={frame?.game ?? match.state}
            motion={practiceBoardMotion(match, { frame, index, frames })}
            canPlay={session.canPlay && !frame}
            label="リバーシの盤面"
            legalMoves={session.canPlay ? getLegalMoves(match.state) : []}
            onPlaceStone={(position) => session.handleAction({ type: "placeStone", position })}
          />
        </StoneRoomBoard>
      {/snippet}
    </PracticeRoomShell>
  {/key}
{:else}
  <PracticeLoading game="reversi" restoring />
{/if}
