import type { ReversiRoom, ReplayReversiMatch, PlayerProfileTarget } from "@tetraboard/protocol";
import type { ReversiState } from "@tetraboard/reversi";
import { PlayerCardView, PlayerReadyBadge } from "./PlayerCardView";
import { PlayerStoneCount } from "./PlayerStoneCount";
import { reversiPlayerClock } from "./playerClocks";
import { useBoardAppearanceSelection } from "../../shared/useBoardAppearanceSettings";
export function ReversiPlayerCard({
  player,
  position,
  self,
  host,
  connected,
  room,
  game,
  now,
  profileTarget,
  showPlayerProfile = true,
  showReadyBadge = true,
}: {
  player: ReversiRoom["players"][number] | ReplayReversiMatch["participants"][number] | null;
  position: "top" | "bottom";
  self: boolean;
  host: boolean;
  showPlayerProfile?: boolean;
  showReadyBadge?: boolean;
  connected?: boolean;
  room?: ReversiRoom;
  game?: ReversiState;
  now?: number;
  profileTarget?: PlayerProfileTarget;
}) {
  const appearance = useBoardAppearanceSelection();
  const color = room?.status === "waiting" ? null : player?.color;
  const state = game ?? (room?.status === "playing" ? room.game : null);
  const clock = room && now !== undefined ? reversiPlayerClock(room, color ?? null, now) : null;
  return (
    <PlayerCardView
      game="reversi"
      profileTarget={
        room && player && showPlayerProfile
          ? { source: "room", roomId: room.id, instanceId: room.instanceId, playerId: player.id }
          : showPlayerProfile
            ? profileTarget
            : null
      }
      player={player}
      position={position}
      self={self}
      host={host}
      connected={connected}
      current={room?.status === "playing" && color === room.game.turn}
      rank={null}
      clock={clock}
      score={
        room?.status === "waiting"
          ? showReadyBadge && player && "ready" in player && player.ready && <PlayerReadyBadge />
          : color &&
            state && (
              <PlayerStoneCount
                color={color}
                count={state.board.flat().filter((c) => c === color).length}
                reversiAppearance={appearance}
              />
            )
      }
    />
  );
}
