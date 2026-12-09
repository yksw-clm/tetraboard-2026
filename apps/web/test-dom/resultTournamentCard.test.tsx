import { expect, test } from "bun:test";
import type { TournamentPublic } from "@tetraboard/protocol";
import { useLocation } from "react-router";
import ResultTournamentCard from "../src/features/tournaments/ResultTournamentCard";
import { profile } from "../test/fixtures/account";
import { act, clock, flush, press, render, rerender, requests, wrap } from "./harness";

const sectionsUrl = "/api/tournaments/lobby?view=sections&game=four-shogi";
const participationUrl = "/api/tournaments/42/participation";
const name = "四人将棋シングルス大会";

function tournament(status: "active" | "upcoming"): TournamentPublic {
  const now = Date.now();
  return {
    id: 42,
    name,
    description: "",
    rulesDescription: "",
    status,
    startsAtMs: now + (status === "upcoming" ? 3_600_000 : -3_600_000),
    endsAtMs: now + 7_200_000,
    entryCount: 3,
    waitingCount: 0,
    playingCount: 0,
    pendingCount: 0,
    completedCount: 0,
    finalizedAtMs: null,
    ruleVersion: 1,
  };
}

function publicTournament(status: "active" | "upcoming") {
  const match = requests.findLast(({ url }) => url === sectionsUrl)!;
  const data = tournament(status);
  match.respond({
    current: status === "active" ? [data] : [],
    upcoming: status === "upcoming" ? [data] : [],
    serverTimeMs: Date.now(),
  });
}

function Location() {
  const { pathname, state } = useLocation();
  return <output>{JSON.stringify({ pathname, state })}</output>;
}

test.each([
  ["upcoming", "not_entered", false, "エントリー"],
  ["upcoming", "not_entered", true, "ゲストでエントリー"],
  ["upcoming", "entered", false, "詳細へ"],
  ["active", "not_entered", false, "エントリー"],
  ["active", "entered", false, "大会に参加"],
  ["active", "unknown", false, "詳細へ"],
] as const)("%s / %s / guest=%s では %s を表示する", async (status, entry, guest, label) => {
  const view = render(
    wrap(guest ? null : profile)(
      <>
        <button>もう一局</button>
        <ResultTournamentCard game="four-shogi" placement="practice_result" />
        <Location />
      </>,
    ),
  );
  expect(view.querySelector("article")).toBeNull();
  await act(async () => clock.advance(0));
  publicTournament(status);
  await flush();
  if (!guest) {
    expect(view.querySelector("article")).toBeNull();
    const request = requests.findLast(({ url }) => url === participationUrl)!;
    request.respond(
      { entered: entry === "entered", status: "idle", controller: "none", controllerVersion: 0 },
      entry === "unknown" ? 503 : 200,
    );
    await flush();
  }
  const card = view.querySelector("article")!;
  expect(card.textContent).toContain(name);
  expect(card.textContent).toContain(status === "active" ? "3人が参加中" : "3人がエントリー中");
  expect(card.textContent?.includes("エントリー済み")).toBe(entry === "entered");
  press(card, label);
  await flush();
  expect(JSON.parse(view.querySelector("output")!.textContent!)).toEqual({
    pathname: "/tournaments/42",
    state: {
      tournamentEntrySource: "practice_result",
      ...(entry === "not_entered" && { tournamentEntryRequested: true }),
    },
  });
});

test.each([200, 503])("公開大会がない、または取得失敗 %i ならカードを出さない", async (status) => {
  const view = render(
    wrap()(<ResultTournamentCard game="four-shogi" placement="practice_result" />),
  );
  await act(async () => clock.advance(0));
  requests
    .findLast(({ url }) => url === sectionsUrl)!
    .respond({ current: [], upcoming: [], serverTimeMs: Date.now() }, status);
  await flush();
  expect(view.querySelector("article")).toBeNull();
  expect(requests.some(({ url }) => url === participationUrl)).toBe(false);
});

test("結果を開いている間は取り直さず、開催中のオンライン対局は退室に遷移を委ねる", async () => {
  const departures: [string, unknown][] = [];
  const view = render(
    wrap(
      null,
      "/rooms/12345",
    )(
      <>
        <ResultTournamentCard
          game="four-shogi"
          placement="room_result"
          leaveForTournament={(path, state) => departures.push([path, state])}
        />
        <Location />
      </>,
    ),
  );
  await act(async () => clock.advance(0));
  publicTournament("active");
  await flush();
  await act(async () => clock.advance(3 * 3_600_000));
  expect(requests.filter(({ url }) => url === sectionsUrl)).toHaveLength(1);
  expect(view.querySelector("article")!.textContent).toContain("開催中");
  press(view, "ゲストでエントリー");
  expect(departures).toEqual([
    ["/tournaments/42", { tournamentEntryRequested: true, tournamentEntrySource: "room_result" }],
  ]);
  expect(JSON.parse(view.querySelector("output")!.textContent!).pathname).toBe("/rooms/12345");
});

test("結果を閉じると取得を中止し、開き直すと取得し直す", async () => {
  const shell = wrap();
  const card = <ResultTournamentCard game="four-shogi" placement="practice_result" />;
  const view = render(shell(card));
  await act(async () => clock.advance(0));
  const previous = requests.findLast(({ url }) => url === sectionsUrl)!;
  rerender(view, shell(null));
  expect(previous.init.signal?.aborted).toBe(true);
  rerender(view, shell(card));
  await act(async () => clock.advance(0));
  expect(requests.filter(({ url }) => url === sectionsUrl)).toHaveLength(2);
  publicTournament("upcoming");
  await flush();
  expect(view.querySelector("article")?.textContent).toContain(name);
});
