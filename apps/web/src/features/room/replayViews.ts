import type { ComponentType } from "react";
import type { GameId } from "@tetraboard/protocol";
import type { MatchReplayDataFor } from "./matchReplayLoader";
import { lazyBoardAppearanceView } from "./lazyBoardAppearanceView";

function replayView<Props extends { match: { id: string } }>(
  game: GameId,
  load: () => Promise<{ default: ComponentType<Props> }>,
) {
  return lazyBoardAppearanceView(game, load, ({ match }) => match.id);
}

export const replayViews = {
  "four-gomoku": replayView("four-gomoku", () => import("./FourGomokuMatchReplayView")),
  gomoku: replayView("gomoku", () => import("./GomokuMatchReplayView")),
  shogi: replayView("shogi", () => import("./ShogiMatchReplayView")),
  reversi: replayView("reversi", () => import("./ReversiMatchReplayView")),
  "four-reversi": replayView("four-reversi", () => import("./FourReversiMatchReplayView")),
  "four-shogi": replayView("four-shogi", () => import("./FourShogiMatchReplayView")),
} satisfies { [G in GameId]: ComponentType<Omit<MatchReplayDataFor<G>, "game">> };
