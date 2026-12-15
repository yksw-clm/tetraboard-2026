import type { FourReversiRoom } from "@tetraboard/protocol";

type PlayingRoom = Extract<FourReversiRoom, { status: "playing" }>;
type Color = PlayingRoom["players"][number]["color"];

export type PracticeIdentity = { name: string; avatarUrl: string | null };
export type FourColorPlayers = { players: Record<Color, string> };

export function fourColorPracticeRoom(
  colors: readonly Color[],
  match: FourColorPlayers & {
    id: string;
    humanSide: Color;
    level: 1 | 2;
    startedAtMs: number;
    events: readonly (
      | { type: "place" }
      | ({ type: "eliminate" } & PlayingRoom["eliminations"][number])
    )[];
  },
  identity: PracticeIdentity = { name: "プレイヤー", avatarUrl: null },
) {
  const { startedAtMs, level } = match;
  let cpuNumber = 0;
  const players = colors.map((color) => {
    const seat = { id: match.players[color], color, ready: true, reconnectDeadline: null } as const;
    return color === match.humanSide
      ? ({ ...seat, kind: "human", ...identity } as const)
      : ({ ...seat, kind: "cpu", name: `CPU ${++cpuNumber}`, level } as const);
  });
  return {
    shared: {
      id: "00000",
      instanceId: match.id,
      publicUpdatedAtMs: startedAtMs,
      lastActivityAtMs: startedAtMs,
    },
    playing: {
      status: "playing" as const,
      roundId: match.id,
      positionRevision: match.events.length,
      players,
      eliminations: match.events.flatMap((event) =>
        event.type === "eliminate" ? [{ color: event.color, reason: event.reason }] : [],
      ),
      clock: {
        remainingMainMs: { black: 0, white: 0, red: 0, blue: 0 },
        turnStartedAt: startedAtMs,
        turnExpiresAt: startedAtMs,
      },
      lastRound: null,
    },
    waiting: {
      status: "waiting" as const,
      roundId: null,
      positionRevision: 0 as const,
      players: players.map((player) => ({ ...player, color: null })),
      game: null,
      eliminations: [],
      clock: null,
    },
    lastRoundPlayers: players.map(({ id, name, color, ...player }) => ({
      id,
      name: player.kind === "cpu" ? `CPU Lv${level}` : name,
      color,
      appearance:
        player.kind === "cpu"
          ? ({ kind: "cpu", level } as const)
          : ({ kind: "human", avatarUrl: player.avatarUrl } as const),
    })),
  };
}
