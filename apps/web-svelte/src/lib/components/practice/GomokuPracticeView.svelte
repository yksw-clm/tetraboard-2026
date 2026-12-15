<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import { session as account } from "#lib/client/session.svelte.ts";
  import { roomSounds, useSoundEffects } from "#lib/client/roomSounds.ts";
  import { PracticeSession } from "#lib/practice/practiceSession.svelte.ts";
  import type { LobbyPracticeEntry } from "#lib/practice/practicePreferences.ts";
  import { practiceBoardMotion, practiceRoom } from "#lib/practice/practicePresentation.ts";
  import { gomokuPractice, gomokuPracticeStorage } from "#lib/practice/gomokuPracticeGame.ts";
  import { createGomokuCpuClient } from "#lib/practice/gomokuCpuClient.ts";
  import { gomokuReplayFrames } from "#lib/replay/gomokuReplay.ts";
  import PracticeRoomShell from "./PracticeRoomShell.svelte";
  import PracticeLoading from "./PracticeLoading.svelte";
  import StoneRoomBoard from "../room/StoneRoomBoard.svelte";
  import Board from "#lib/board/gomoku/GomokuBoard.svelte";
  let { resume, options }: { resume: boolean; options: LobbyPracticeEntry | null } = $props();
  useSoundEffects();
  const session = untrack(
    () =>
      new PracticeSession(
        { resume, ...options, play: (sounds) => roomSounds.play(sounds) },
        gomokuPractice,
        gomokuPracticeStorage,
        createGomokuCpuClient,
      ),
  );
  onDestroy(() => session.dispose());
  const match = $derived(session.match);
  const { room, registered } = $derived(
    practiceRoom(
      match,
      account.current.status === "signed-in" ? account.current.user : null,
      gomokuPractice.toRoomView,
    ),
  );
  const frames = $derived(room?.lastRound ? gomokuReplayFrames(room.lastRound) : []);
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
            onPlaceStone={(position) => session.handleAction({ type: "placeStone", position })}
          />
        </StoneRoomBoard>
      {/snippet}
    </PracticeRoomShell>
  {/key}
{:else}
  <PracticeLoading game="gomoku" restoring />
{/if}
