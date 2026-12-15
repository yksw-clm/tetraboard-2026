import { test, expect, mock, beforeEach, afterEach } from "bun:test";
import { mount, unmount, flushSync } from "svelte";
import { roomTimeControl } from "@tetraboard/protocol";
import { detail, winner } from "../test/tournamentFixtures.ts";
import { session } from "../src/lib/client/session.svelte.ts";
import TournamentList from "../src/lib/components/tournaments/TournamentList.svelte";

const goto = mock(async (_path: string) => {});
mock.module("$app/navigation", () => ({ goto }));
mock.module("$app/state", () => ({
  page: { params: { id: "999" }, url: new URL("https://tetraboard.net/tournaments/999") },
}));
const { default: Missing } = await import("../src/routes/tournaments/[id]/+error.svelte");
const { default: Screen } = await import("../src/routes/tournaments/[id]/TournamentScreen.svelte");
const { default: Detail } =
  await import("../src/lib/components/tournaments/TournamentDetail.svelte");
const original = globalThis.fetch;
let component: ReturnType<typeof mount>;
let target: HTMLDivElement;
let data = detail("active");
const instanceId = "00000000-0000-4000-8000-000000000010";
const room = {
  id: "12345",
  game: "four-shogi",
  mode: "singles",
  tournamentId: 7,
  instanceId,
  status: "playing",
  hostName: null,
  timeControl: roomTimeControl,
  capacity: 4,
  openSeats: 0,
  humanCount: 0,
  cpuCount: 0,
  updatedAtMs: 1,
  participants: [],
};
const self = { ...winner, name: "本人", username: "me", rank: 7, self: true };
const paths: string[] = [];
beforeEach(() => {
  target = document.createElement("div");
  document.body.append(target);
  goto.mockClear();
  paths.length = 0;
  session.current = { status: "signed-out" };
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const path = String(input);
    paths.push(path);
    if (path.includes("/lobby/rooms"))
      return Response.json({
        rooms: [
          room,
          { ...room, id: "22345", tournamentId: 8 },
          { ...room, id: "32345", status: "waiting", openSeats: 4 },
        ],
        totalCount: 3,
        nextCursor: null,
      });
    if (path.includes("/standings?"))
      return Response.json(
        path.includes("cursor=")
          ? { standings: [self], self, nextCursor: null }
          : {
              standings: [winner, { ...winner, rank: 6, name: "六位", username: "six" }],
              nextCursor: "next",
              self,
            },
      );
    if (path.includes("?game=all")) {
      const more = path.includes("cursor=");
      return Response.json({
        tournaments: [
          {
            id: more ? 6 : 7,
            game: "four-shogi",
            name: more ? "前回" : "今回",
            status: more ? "finished" : "upcoming",
            entryCount: 1,
            startsAtMs: 1,
            endsAtMs: 2,
            winners: [],
          },
        ],
        nextCursor: more ? null : "next",
        serverTimeMs: 1,
      });
    }
    return Response.json(data);
  }) as typeof fetch;
});
afterEach(async () => {
  await unmount(component);
  target.remove();
  session.current = { status: "signed-out" };
  globalThis.fetch = original;
});
async function waitFor(text: string) {
  for (let i = 0; i < 60 && !target.textContent?.includes(text); i++) await Bun.sleep(5);
  expect(target.textContent).toContain(text);
}
function click(label: string) {
  const button = Array.from(target.querySelectorAll("button")).find(
    (b) => b.textContent?.trim() === label || b.getAttribute("aria-label") === label,
  );
  expect(button).toBeDefined();
  button!.click();
  flushSync();
}
function show() {
  component = mount(Detail, { target, props: { id: 7, onUpdate: () => {} } });
  flushSync();
}
test("一覧は全ゲームを取得し、続きを足しても先頭から詳細へ移れる", async () => {
  component = mount(TournamentList, { target, props: { game: "all", headingLevel: "h1" } });
  flushSync();
  await waitFor("詳細へ");
  click("もっと見る");
  await waitFor("結果を見る");
  expect(Array.from(target.querySelectorAll("a"), (a) => a.getAttribute("href"))).toEqual([
    "/tournaments/7",
    "/tournaments/6",
  ]);
  expect(target.querySelector("h1")?.textContent?.trim()).toBe("大会一覧");
});
test("開催前は開催日時とルールを表示し、順位、参加操作とチャットを出さない", async () => {
  data = detail("upcoming");
  show();
  await waitFor("エントリー受付中");
  expect(target.textContent).toContain("開催前です");
  expect(target.textContent).toContain("独自ルール");
  expect(target.querySelector("table")).toBeNull();
  expect(target.querySelectorAll("button,textarea")).toHaveLength(1);
  const back = target.querySelector("button")!;
  expect(back.classList.contains("button--md")).toBeTrue();
  expect(back.classList.contains("gap-[9px]")).toBeTrue();
  expect(back.querySelector("svg.rotate-180")).not.toBeNull();
  click("四人将棋ロビーへ");
  expect(goto).toHaveBeenCalledWith("/games/four-shogi");
  expect(paths).toEqual(["/api/tournaments/7?includeProfiles=1"]);
});
test("開催中は残り時間と対象大会で対局中の部屋への観戦リンクだけを出す", async () => {
  data = detail("active");
  data.tournament.endsAtMs = Date.now() + 3890000;
  show();
  await waitFor("観戦");
  expect(target.textContent).toContain("終了まであと1時間05分");
  expect(target.textContent).toContain("現在2局が対局中です");
  expect(
    Array.from(target.querySelectorAll('a[href^="/rooms/"]'), (a) => a.getAttribute("href")),
  ).toEqual([`/rooms/12345?invite=${instanceId}&watch=1`]);
  expect(target.textContent).not.toContain("大会へ");
});
test("集計中は暫定順位と進行中の部屋を残す", async () => {
  data = detail("settling");
  show();
  await waitFor("結果発表待ち");
  expect(target.textContent).toContain("進行中2局・保存待ち1局");
  expect(target.textContent).toContain("順位は暫定");
  expect(target.textContent).toContain("進行中の部屋");
  expect(target.querySelector("table")).not.toBeNull();
});
test("終了後は同率優勝、本人の最終成績、全員のページ送りと行の開閉を表示する", async () => {
  session.current = {
    status: "signed-in",
    user: { name: "本人", username: "me", profileCompleted: true, isGuest: false, avatarUrl: null },
  };
  data = detail("finished");
  data.standings.push({ ...winner, name: "同点", username: "tie" });
  data.self = self;
  data.nextTournament = { ...detail("upcoming").tournament, id: 8 };
  show();
  await waitFor("同率優勝");
  expect(target.textContent).toContain("本人さんの最終成績");
  expect(target.querySelector('a[href="/tournaments/8"]')).not.toBeNull();
  expect(target.querySelector("table")?.textContent).toContain("1.75");
  click("本人の成績を表示");
  expect(target.querySelector('[aria-label="本人の大会成績"]')?.closest("tr")?.hidden).toBeFalse();
  click("全員を見る");
  await waitFor("六位");
  click("もっと見る");
  for (let i = 0; i < 60 && target.textContent?.includes("もっと見る"); i++) await Bun.sleep(5);
  expect(target.querySelector("table")?.textContent?.match(/本人/g)).toHaveLength(1);
  expect(target.querySelector("table")?.textContent).not.toContain("⋯");
  click("上位5位に戻る");
  expect(target.textContent).not.toContain("六位");
  expect(target.textContent).not.toContain("進行中の部屋");
});
test("四人リバーシで有効対局がなければ表彰と撃破数を出さない", async () => {
  data = detail("finished");
  data.tournament.ruleVersion = 2;
  data.tournament.settings = {
    game: "four-reversi",
    mode: "singles",
    timeControl: roomTimeControl,
  };
  data.tournament.completedCount = 0;
  data.standings = [];
  show();
  await waitFor("対局不成立");
  expect(target.querySelector('[aria-label="大会の表彰"]')).toBeNull();
  expect(target.textContent).not.toContain("撃破");
  expect(target.querySelector('a[href="/games/four-reversi"]')).not.toBeNull();
  click("四人リバーシロビーへ");
  expect(goto).toHaveBeenCalledWith("/games/four-reversi");
});

test("タブに戻ると詳細を更新し、結果確定後は観戦欄を閉じる", async () => {
  data = detail("active");
  show();
  await waitFor("観戦");
  data = detail("finished");
  document.dispatchEvent(new Event("visibilitychange"));
  await waitFor("最終順位");
  expect(target.textContent).not.toContain("進行中の部屋");
  expect(paths.filter((path) => path === "/api/tournaments/7?includeProfiles=1")).toHaveLength(2);
});

for (const status of [404, 503]) {
  test(`大会の取得が ${status} でもロビーへのボタンとフッターを残し、同じ大会を再取得する`, async () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      paths.push(String(input));
      if (paths.length === 1) return new Response("Unavailable", { status });
      const next = detail("upcoming");
      next.tournament.id = 999;
      return Response.json(next);
    }) as typeof fetch;
    component =
      status === 404
        ? mount(Missing, { target })
        : mount(Screen, {
            target,
            props: {
              id: 999,
              origin: "https://tetraboard.net",
              indexable: true,
              content: undefined,
            },
          });
    flushSync();
    await waitFor("通信に失敗しました。もう一度お試しください。");
    expect(document.title).toBe("TetraBoard");
    expect(target.querySelector("footer")).not.toBeNull();
    expect(target.querySelector("main > button")?.textContent?.trim()).toBe("四人将棋ロビーへ");
    click("再取得");
    await waitFor("冬の大会");
    expect(paths).toEqual(Array(2).fill("/api/tournaments/999?includeProfiles=1"));
    expect(target.querySelector('[role="alert"]')).toBeNull();
    expect(document.title).toBe("冬の大会｜TetraBoard");
  });
}
