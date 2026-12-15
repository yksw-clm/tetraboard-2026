export type PracticeIdentity = { name: string; avatarUrl: string | null };

export function practiceRoomBase({ id, startedAtMs }: { id: string; startedAtMs: number }) {
  return {
    id: "00000",
    instanceId: id,
    publicUpdatedAtMs: startedAtMs,
    lastActivityAtMs: startedAtMs,
  };
}

export function practiceClock<Seat extends string>(
  { startedAtMs }: { startedAtMs: number },
  remainingMainMs: Record<Seat, number>,
) {
  // ルーム表示の型に合わせるための値で、練習対局の計時には使いません。
  return { remainingMainMs, turnStartedAt: startedAtMs, turnExpiresAt: startedAtMs };
}

export function practicePlayer(
  id: string,
  level: 1 | 2,
  human: boolean,
  identity: PracticeIdentity = { name: "プレイヤー", avatarUrl: null },
) {
  const common = { id, ready: true, reconnectDeadline: null } as const;
  return human
    ? ({ ...common, kind: "human", ...identity } as const)
    : ({ ...common, kind: "cpu", level, name: "CPU 1" } as const);
}

export function practiceRoundPlayer(player: ReturnType<typeof practicePlayer>) {
  return player.kind === "cpu"
    ? {
        id: player.id,
        name: `CPU Lv${player.level}`,
        appearance: { kind: "cpu" as const, level: player.level },
      }
    : {
        id: player.id,
        name: player.name,
        appearance: { kind: "human" as const, avatarUrl: player.avatarUrl },
      };
}

export function twoPlayerSelfRank<Seat extends string>({
  humanSide,
  state: { result },
}: {
  humanSide: Seat;
  state: { result: { winner: Seat | null } | null };
}): 1 | 2 | null {
  if (!result) return null;
  return result.winner === null || result.winner === humanSide ? 1 : 2;
}
