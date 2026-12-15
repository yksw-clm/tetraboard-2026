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

function indexFrames<G extends GameId, F extends { label: string; accessibleLabel?: string }>(
  game: G,
  frames: F[],
) {
  const positions: readonly { label: string; accessibleLabel?: string }[] = frames;
  return {
    positions,
    frameAt(position: number) {
      const frame = frames[position];
      return frame ? { game, frame } : null;
    },
  };
}

export async function loadAttachmentFrames(match: ReplayMatch, signal: AbortSignal) {
  if (isFourReversiMatch(match)) {
    const { replayFrames } = await import("./replay/replayFrames.ts");
    return indexFrames("four-reversi", replayFrames(match));
  }
  if (isReversiMatch(match)) {
    const { reversiReplayFrames } = await import("./replay/reversiReplay.ts");
    return indexFrames("reversi", reversiReplayFrames(match));
  }
  if (isGomokuMatch(match)) {
    const { gomokuReplayFrames } = await import("./replay/gomokuReplay.ts");
    return indexFrames("gomoku", gomokuReplayFrames(match));
  }
  if (isFourGomokuMatch(match)) {
    const { fourGomokuReplayFrames } = await import("./replay/fourGomokuReplay.ts");
    return indexFrames("four-gomoku", fourGomokuReplayFrames(match));
  }
  if (isShogiMatch(match)) {
    const { fetchShogiMatchReplay } = await import("./replay/standardShogiMatchReplay.ts");
    return indexFrames("shogi", await fetchShogiMatchReplay(match, signal));
  }
  if (isFourShogiMatch(match)) {
    const { fetchFourShogiMatchReplay } = await import("./replay/fourShogiMatchReplay.ts");
    return indexFrames("four-shogi", await fetchFourShogiMatchReplay(match, signal));
  }
  return assertNever(match);
}
