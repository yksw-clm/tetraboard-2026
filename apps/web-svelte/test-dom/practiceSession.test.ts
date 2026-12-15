import { afterEach, expect, test } from "bun:test";
import { createGomokuCpuClient } from "../src/lib/practice/gomokuCpuClient.ts";
import type { FunnelEventInput } from "@tetraboard/protocol/funnel-events";
import { gomokuPractice, gomokuPracticeStorage } from "../src/lib/practice/gomokuPracticeGame.ts";
import { reversiPracticeStorage } from "../src/lib/practice/reversiPracticeGame.ts";
import { PracticeSession } from "../src/lib/practice/practiceSession.svelte.ts";
import { CpuChunkLoadError } from "../src/lib/practice/cpuClient.ts";
import { readPracticeOptions } from "../src/lib/practice/practicePreferences.ts";

const key = "tetraboard:practice:gomoku";
const optionsKey = "tetraboard:practice-options:gomoku";
afterEach(() => {
  sessionStorage.removeItem(key);
  sessionStorage.removeItem(optionsKey);
  sessionStorage.removeItem("tetraboard:practice:reversi");
});

function snapshot() {
  return {
    id: crypto.randomUUID(),
    humanSide: "black",
    level: 2,
    startedAtMs: 123,
    entry: "lobby",
    endReported: false,
    players: { black: crypto.randomUUID(), white: crypto.randomUUID() },
    moves: [],
    mode: "singles",
    version: 3,
  };
}

test("React 版のリバーシの投了を復元し、同じキーと JSON で保存する", async () => {
  const name = "tetraboard:practice:reversi";
  const raw = JSON.stringify({ ...snapshot(), moves: ["resigned"], endReported: true });
  sessionStorage.setItem(name, raw);
  const { match } = await reversiPracticeStorage.readPracticeMatch();
  if (!match) throw new Error("復元失敗");
  expect(match.state.status).toBe("finished");
  sessionStorage.removeItem(name);
  expect(reversiPracticeStorage.savePracticeMatch(match)).toBe(true);
  expect(sessionStorage.getItem(name)).toBe(raw);
});

const place = (x: number) => ({ type: "placeStone" as const, position: { x, y: 7 } });
test("五目並べの復元時には開始を再送せず、CPU の待ち時間と投了、再戦、退室を反映する", async () => {
  const saved = snapshot();
  sessionStorage.setItem(key, JSON.stringify(saved));
  const events: FunnelEventInput[] = [];
  const cpuPlaced = Promise.withResolvers<number>();
  let puts = 0;
  const session = new PracticeSession(
    {
      resume: true,
      send: (e) => events.push(e),
      play: (sounds) => {
        if (sounds.includes("put") && ++puts === 2) cpuPlaced.resolve(performance.now());
      },
    },
    gomokuPractice,
    gomokuPracticeStorage,
    () => ({
      chooseCpuAction: async () => place(8),
      dispose() {},
    }),
  );
  try {
    expect(session.match).toBeNull();
    await Bun.sleep(0);
    expect(events).toEqual([]);
    expect(session.canPlay).toBe(true);
    const started = performance.now();
    expect(session.handleAction(place(7))).toBe(true);
    expect(session.handleAction(place(9))).toBe(false);
    expect(sessionStorage.getItem(key)).toBe(
      JSON.stringify({ ...saved, moves: [place(7).position] }),
    );
    await Bun.sleep(0);
    expect(session.match?.events).toHaveLength(1);
    expect((await cpuPlaced.promise) - started).toBeGreaterThanOrEqual(999);
    expect(session.match?.events).toHaveLength(2);
    session.handleResignClick();
    expect(sessionStorage.getItem(key)).toBe(
      JSON.stringify({
        ...saved,
        endReported: true,
        moves: [place(7).position, place(8).position, "resigned"],
      }),
    );
    session.start(1, "singles", "rematch");
    expect(session.match?.id).not.toBe(saved.id);
    expect(session.match?.events).toHaveLength(0);
    expect(sessionStorage.getItem(optionsKey)).toBe('{"level":1,"mode":"singles"}');
    expect(readPracticeOptions("gomoku")).toEqual({ level: 1, mode: "singles" });
    expect(events).toEqual([
      expect.objectContaining({
        name: "local_cpu_match_ended",
        localMatchId: saved.id,
        result: "completed",
        reason: "resigned",
        rank: 2,
      }),
      {
        name: "local_cpu_match_started",
        game: "gomoku",
        localMatchId: session.match?.id,
        cpuLevel: 1,
        entry: "rematch",
        mode: "singles",
        cpus: 1,
      },
    ]);
    session.leave();
    expect(events.at(-1)).toMatchObject({ result: "abandoned", reason: "left" });
    expect(sessionStorage.getItem(key)).toBeNull();
  } finally {
    session.dispose();
  }
});

test("読み込み失敗後に再試行し、やり直しと破棄で古い要求を中断する", async () => {
  sessionStorage.setItem(key, JSON.stringify({ ...snapshot(), humanSide: "white" }));
  const signals: AbortSignal[] = [];
  const events: FunnelEventInput[] = [];
  const session = new PracticeSession(
    { resume: true, send: (e) => events.push(e) },
    gomokuPractice,
    gomokuPracticeStorage,
    () => ({
      async chooseCpuAction(_, signal) {
        signals.push(signal);
        if (signals.length === 1) throw new CpuChunkLoadError();
        return place(7);
      },
      dispose() {},
    }),
  );
  try {
    await Bun.sleep(0);
    expect(session.cpuFailure).toBe("reload");
    session.retryCpu();
    await Bun.sleep(0);
    expect(session.cpuFailure).toBeNull();
    expect(signals[1]?.aborted).toBe(false);
    session.start(2, "singles", "restart");
    expect(signals[1]?.aborted).toBe(true);
    expect(events[0]).toMatchObject({ result: "abandoned", reason: "restart" });
    expect(events[1]).toMatchObject({ name: "local_cpu_match_started", entry: "restart" });
  } finally {
    session.dispose();
  }
  expect(signals.every((signal) => signal.aborted)).toBe(true);
});

test("復元中に画面を破棄しても保存を上書きせず、新しい局を計測しない", async () => {
  sessionStorage.setItem(key, "{}");
  const events: FunnelEventInput[] = [];
  const session = new PracticeSession(
    { resume: true, send: (e) => events.push(e) },
    gomokuPractice,
    gomokuPracticeStorage,
    createGomokuCpuClient,
  );
  session.dispose();
  await Bun.sleep(0);
  expect(session.match).toBeNull();
  expect(sessionStorage.getItem(key)).toBe("{}");
  expect(events).toEqual([]);
});
