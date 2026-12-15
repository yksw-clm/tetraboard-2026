import {
  assertNever,
  isFourGomokuMatch,
  isFourReversiMatch,
  isFourShogiMatch,
  isGomokuMatch,
  isReversiMatch,
  isShogiMatch,
  type ReplayMatch,
} from "@tetraboard/protocol";
import type { GameId } from "@tetraboard/protocol/games";

type PositionLabel = { label: string; accessibleLabel?: string };

function indexFrames<G extends GameId, M extends ReplayMatch, F extends PositionLabel>(
  game: G,
  match: M,
  frames: F[],
) {
  const positions: readonly PositionLabel[] = frames;
  return {
    game,
    match,
    frames,
    positions,
    frameAt(position: number) {
      const frame = frames[position];
      return frame ? { game, frame } : null;
    },
  };
}

export async function loadFrames(match: ReplayMatch, signal: AbortSignal) {
  if (isFourReversiMatch(match)) {
    const { replayFrames } = await import("./replayFrames.ts");
    return indexFrames("four-reversi", match, replayFrames(match));
  }
  if (isReversiMatch(match)) {
    const { reversiReplayFrames } = await import("./reversiReplay.ts");
    return indexFrames("reversi", match, reversiReplayFrames(match));
  }
  if (isGomokuMatch(match)) {
    const { gomokuReplayFrames } = await import("./gomokuReplay.ts");
    return indexFrames("gomoku", match, gomokuReplayFrames(match));
  }
  if (isFourGomokuMatch(match)) {
    const { fourGomokuReplayFrames } = await import("./fourGomokuReplay.ts");
    return indexFrames("four-gomoku", match, fourGomokuReplayFrames(match));
  }
  if (isShogiMatch(match)) {
    const { fetchShogiMatchReplay } = await import("./standardShogiMatchReplay.ts");
    return indexFrames("shogi", match, await fetchShogiMatchReplay(match, signal));
  }
  if (isFourShogiMatch(match)) {
    const { fetchFourShogiMatchReplay } = await import("./fourShogiMatchReplay.ts");
    return indexFrames("four-shogi", match, await fetchFourShogiMatchReplay(match, signal));
  }
  return assertNever(match);
}

export type ReplayData = Awaited<ReturnType<typeof loadFrames>>;
