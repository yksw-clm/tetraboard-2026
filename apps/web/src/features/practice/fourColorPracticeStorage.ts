import { colors, type Color, type Position } from "@tetraboard/four-reversi";
import { fourGomokuPractice, type FourGomokuPracticeMatch } from "./fourGomokuPracticeGame";
import { fourReversiPractice, type FourReversiPracticeMatch } from "./fourReversiPracticeGame";
import {
  createPracticeStorage,
  isLocalId,
  isRecord,
  readBoardPosition,
  readMatchMetadata,
} from "./practiceStorage";

function createFourColorPracticeStorage<
  Match extends FourReversiPracticeMatch | FourGomokuPracticeMatch,
>(
  game: Match["game"],
  {
    applyCpuAction,
    applyHumanAction,
    getTurn,
    initializePracticeMatch,
    resign,
  }: {
    initializePracticeMatch: (
      metadata: NonNullable<ReturnType<typeof readMatchMetadata>> & { humanSide: Color },
      players: Record<Color, string>,
    ) => Match;
    getTurn: (match: Match) => Color | null;
    applyCpuAction: (match: Match, action: { type: "placeStone"; position: Position }) => Match;
    applyHumanAction: (match: Match, action: { type: "placeStone"; position: Position }) => Match;
    resign: (match: Match) => Match;
  },
) {
  return createPracticeStorage<Match>(game, {
    snapshot({ id, humanSide, level, startedAtMs, entry, endReported, players, events }) {
      return {
        id,
        humanSide,
        level,
        startedAtMs,
        entry,
        endReported,
        players,
        moves: events.map((event) => (event.type === "place" ? event.position : "resigned")),
      };
    },
    restore(value, signal) {
      const metadata = readMatchMetadata(value);
      const humanSide = colors.find((color) => color === value.humanSide);
      const { players, moves } = value;
      if (!metadata || !humanSide || !isRecord(players) || !Array.isArray(moves)) return null;
      const { black, white, red, blue } = players;
      if (!isLocalId(black) || !isLocalId(white) || !isLocalId(red) || !isLocalId(blue))
        return null;
      if (new Set([black, white, red, blue]).size !== colors.length) return null;

      signal?.throwIfAborted();
      let match = initializePracticeMatch({ ...metadata, humanSide }, { black, white, red, blue });
      const size = match.state.board.length;
      for (const move of moves as unknown[]) {
        let next: Match;
        if (move === "resigned") {
          next = resign(match);
        } else {
          const position = readBoardPosition(move, size);
          if (!position) return null;
          const apply = getTurn(match) === humanSide ? applyHumanAction : applyCpuAction;
          next = apply(match, { type: "placeStone", position });
        }
        if (next === match) return null;
        match = next;
      }
      return match;
    },
  });
}

export const fourReversiPracticeStorage = createFourColorPracticeStorage(
  "four-reversi",
  fourReversiPractice,
);
export const fourGomokuPracticeStorage = createFourColorPracticeStorage(
  "four-gomoku",
  fourGomokuPractice,
);
