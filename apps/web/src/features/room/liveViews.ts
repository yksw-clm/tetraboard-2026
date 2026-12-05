import type { ComponentType } from "react";
import type { GameId } from "@tetraboard/protocol";
import type { RoomLoaderDataFor } from "./roomLoader";
import { lazyBoardAppearanceView } from "./lazyBoardAppearanceView";
export type LivePropsFor<G extends GameId> = {
  initialRoom: RoomLoaderDataFor<G>["room"];
  initialMembership: RoomLoaderDataFor<G>["membership"];
  initialPresence: RoomLoaderDataFor<G>["presence"];
  initialServerNowMs: number;
  invited: boolean;
};

function liveView<Props extends { initialRoom: { instanceId: string } }>(
  game: GameId,
  load: () => Promise<{ default: ComponentType<Props> }>,
) {
  return lazyBoardAppearanceView(game, load, ({ initialRoom }) => initialRoom.instanceId);
}

export const liveViews = {
  "four-gomoku": liveView("four-gomoku", () => import("./FourGomokuRoomDetail")),
  gomoku: liveView("gomoku", () => import("./GomokuRoomDetail")),
  shogi: liveView("shogi", () => import("./ShogiRoomDetail")),
  reversi: liveView("reversi", () => import("./ReversiRoomDetail")),
  "four-reversi": liveView("four-reversi", () => import("./FourReversiRoomDetail")),
  "four-shogi": liveView("four-shogi", () => import("./FourShogiRoomDetail")),
} satisfies { [G in GameId]: ComponentType<LivePropsFor<G>> };
