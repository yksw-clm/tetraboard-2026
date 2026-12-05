import { createContext } from "react";
import type { AvatarFrameTarget, Room, PlayerAppearance } from "@tetraboard/protocol";
import { playerAppearance } from "./roomCommonPresentation";

export type ResultPlayer = { id: string; name: string; appearance?: PlayerAppearance };

export function resultPlayer(
  player: ResultPlayer,
  currentPlayers: Room["players"] = [],
): ResultPlayer {
  const current = currentPlayers.find((entry) => entry.id === player.id);
  return {
    ...player,
    appearance: player.appearance ?? (current ? playerAppearance(current) : undefined),
  };
}

type ResultSource =
  | Omit<Extract<AvatarFrameTarget, { source: "match" }>, "playerId">
  | Omit<Extract<AvatarFrameTarget, { source: "result" }>, "playerId">;

export const ResultAvatarSource = createContext<ResultSource | undefined>(undefined);
