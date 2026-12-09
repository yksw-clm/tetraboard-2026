import { expect, test } from "bun:test";
import {
  legacyTournamentSettings,
  nextTournaments,
  type TournamentPublic,
  type TournamentSettings,
} from "../src/tournaments";

function tournament(
  id: number,
  game: TournamentSettings["game"],
  status: TournamentPublic["status"],
  startsAtMs: number,
  endsAtMs: number,
): TournamentPublic {
  const settings: TournamentSettings =
    game === "four-shogi"
      ? legacyTournamentSettings
      : { game, mode: "singles", timeControl: { mainTimeMs: 0, byoyomiMs: 30_000 } };
  return {
    id,
    name: `大会${id}`,
    description: "",
    rulesDescription: "",
    status,
    startsAtMs,
    endsAtMs,
    entryCount: 0,
    waitingCount: 0,
    playingCount: 0,
    pendingCount: 0,
    completedCount: 0,
    ruleVersion: 2,
    settings,
    finalizedAtMs: status === "finished" ? endsAtMs : null,
  };
}

test("ゲームごとに開催中を優先し、開催中は終了、開催前は開始が近い順で同時刻は大会番号順に選ぶ", () => {
  const current = [
    tournament(20, "four-shogi", "active", 100, 900),
    tournament(21, "four-shogi", "active", 100, 800),
    tournament(19, "four-shogi", "active", 100, 800),
    tournament(11, "four-reversi", "active", 100, 700),
  ];
  const upcoming = [
    tournament(32, "four-gomoku", "upcoming", 900, 2000),
    tournament(33, "four-gomoku", "upcoming", 800, 2000),
    tournament(31, "four-gomoku", "upcoming", 800, 2000),
    tournament(25, "four-shogi", "upcoming", 950, 2000),
  ];
  expect(nextTournaments({ current, upcoming, serverTimeMs: 500 }).map(({ id }) => id)).toEqual([
    11, 19, 31,
  ]);
});

test("時刻を過ぎた大会、結果発表待ち、結果確定を含めない", () => {
  const current = [
    tournament(1, "four-shogi", "active", 100, 500),
    tournament(2, "four-reversi", "settling", 100, 500),
    tournament(3, "four-gomoku", "finished", 100, 500),
  ];
  const upcoming = [tournament(4, "four-shogi", "upcoming", 500, 900)];
  expect(nextTournaments({ current, upcoming, serverTimeMs: 499 }, 500)).toEqual([]);
});
