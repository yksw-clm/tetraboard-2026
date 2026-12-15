import { test, expect, mock, spyOn, beforeEach, afterEach } from "bun:test";
import { mockKit } from "./kit.ts";
import { mount, unmount, flushSync } from "svelte";
import { roomTimeControl, type TournamentParticipation } from "@tetraboard/protocol";
import { detail, winner } from "../test/tournamentFixtures.ts";
import { session } from "../src/lib/client/session.svelte.ts";
import TournamentList from "../src/lib/components/tournaments/TournamentList.svelte";

const goto = mock(async (_path: string) => {});
const navigation: Record<string, unknown> = {};

mockKit(
  {
    state: navigation,
    params: { id: "999" },
    url: new URL("https://tetraboard.net/tournaments/999"),
  },
  { goto },
);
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
const chat = {
  messages: [],
  nextCursor: null,
  acceptingPosts: true,
  postingStopped: false,
  availableAtMs: 0,
  serverTimeMs: 1000,
  entered: false,
  closesAtMs: null,
};
const chatPath = "/api/tournaments/7/chat?limit=50";
const idle: TournamentParticipation = {
  entered: false,
  status: "idle",
  controller: "none",
  controllerVersion: 0,
};
const profileId = "00000000-0000-4000-8000-000000000021";
const account = {
  profileId,
  name: "本人",
  username: "me",
  profileCompleted: true,
  avatarUrl: null,
};
const queueKey = "tetraboard:tournament:7:" + profileId + ":queue";
const draftKey = "tetraboard:tournament-chat:7:draft";

let restoreBeacon: () => void;
beforeEach(() => {
  const beacon = spyOn(navigator, "sendBeacon").mockReturnValue(true);
  restoreBeacon = () => beacon.mockRestore();
  sessionStorage.clear();
  for (const key of Object.keys(navigation)) delete navigation[key];

  target = document.createElement("div");
  document.body.append(target);
  goto.mockClear();
  paths.length = 0;
  session.current = { status: "signed-out" };
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const path = String(input);
    paths.push(path);
    if (path.includes("/chat?")) return Response.json(chat);
    if (path.endsWith("/participation")) return Response.json(idle);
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
  restoreBeacon();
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
for (const [status, count] of [
  ["upcoming", "現在5人がエントリー中"],
  ["active", "現在5人が参加中"],
  ["finished", "5人がエントリー"],
] as const) {
  test(`${status} の人数と勝ち点に余分な空白がなく、フッターはお知らせから始まる`, async () => {
    data = detail(status);
    data.tournament.entryCount = 5;
    show();
    await waitFor("大会ルール");
    const summary = target.querySelector("h1")!.closest(".card")!;
    expect(summary.querySelector("p strong")?.parentElement?.textContent).toBe(count);
    const scores = target.querySelectorAll(".grid-cols-4 strong");
    expect(Array.from(scores, (score) => score.textContent)).toEqual(["4点", "2点", "1点", "0点"]);
    if (status !== "upcoming") {
      expect(target.querySelector("tbody td strong + span")?.parentElement?.textContent).toBe(
        "1.75点",
      );
    }
    expect(target.querySelector("footer a")?.getAttribute("href")).toBe("/updates");
    expect(target.querySelector('footer a[href="/feedback"]')).toBeNull();
  });
}
test("開催前は開催日時、ルール、参加操作とチャットを表示し、順位を出さない", async () => {
  data = detail("upcoming");
  show();
  await waitFor("エントリー受付中");
  expect(target.textContent).toContain("開催前です");
  expect(target.textContent).toContain("独自ルール");
  expect(target.querySelector("table")).toBeNull();
  await waitFor("投稿にはこの大会へのエントリーが必要です。");
  expect(target.textContent).toContain("ゲストでエントリー");
  expect(target.querySelector("form")).toBeNull();
  const back = target.querySelector("button")!;
  expect(back.classList.contains("button--md")).toBeTrue();
  expect(back.classList.contains("gap-[9px]")).toBeTrue();
  expect(back.querySelector("svg.rotate-180")).not.toBeNull();
  click("四人将棋ロビーへ");
  expect(goto).toHaveBeenCalledWith("/games/four-shogi");
  expect(paths).toEqual(["/api/tournaments/7?includeProfiles=1", chatPath]);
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
  expect(
    Array.from(target.querySelectorAll("a,button"), (el) => el.textContent?.trim()),
  ).not.toContain("大会へ");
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
      if (String(input).includes("/chat?")) return Response.json(chat);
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
    await waitFor("投稿にはこの大会へのエントリーが必要です。");
    expect(paths).toEqual([
      ...Array(2).fill("/api/tournaments/999?includeProfiles=1"),
      "/api/tournaments/999/chat?limit=50",
    ]);
    expect(target.querySelector('[role="alert"]')).toBeNull();
    expect(document.title).toBe("冬の大会｜TetraBoard");
  });
}

function active() {
  data = detail("active");
  data.tournament.endsAtMs = Date.now() + 600000;
  session.current = { status: "signed-in", user: account };
}
function intercept(handle: (path: string, init: RequestInit) => Response | undefined) {
  const fallback = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) =>
    handle(String(input), init ?? {}) ?? fallback(input, init)) as typeof fetch;
}
async function until(check: () => boolean) {
  for (let i = 0; i < 60 && !check(); i++) await Bun.sleep(5);
  expect(check()).toBeTrue();
}
function inputValue(value: string) {
  const field = target.querySelector("input")!;
  field.value = value;
  field.dispatchEvent(new Event("input", { bubbles: true }));
  flushSync();
}
const token = "a".repeat(64);
test("randomUUID が使えなくても UUID v4 を送信・保存して大会の待機を開始する", async () => {
  active();
  let status: TournamentParticipation = { ...idle, entered: true };
  intercept((path, init) => {
    if (path.endsWith("/participation")) return Response.json(status);
    if (path.endsWith("/queue") && init.method === "POST") {
      const { operationId } = JSON.parse(String(init.body));
      status = {
        entered: true,
        status: "waiting",
        controller: "self",
        controllerVersion: 1,
        operationId,
      };
      return Response.json({});
    }
  });
  const randomUUID = spyOn(crypto, "randomUUID").mockImplementation(() => {
    throw new Error("randomUUID unavailable");
  });
  try {
    show();
    await until(() =>
      Array.from(target.querySelectorAll("button")).some(
        (b) => !b.disabled && b.textContent?.trim() === "対局する",
      ),
    );
    click("対局する");
    await waitFor("対戦相手を探しています");
    const saved = JSON.parse(sessionStorage.getItem(queueKey)!);
    expect(saved.operationId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(saved.operationId).toBe(status.operationId);
  } finally {
    randomUUID.mockRestore();
  }
});

test("ロビーからエントリーし、待機の資格を保存して取り消し、再待機で成立した対局へ移る", async () => {
  active();
  Object.assign(navigation, { tournamentEntryRequested: true, tournamentEntrySource: "lobby" });
  let status: TournamentParticipation = idle;
  let tab = "";
  let entries = 0;
  let cancelled: unknown, claimed: unknown;
  const headers: string[] = [];
  intercept((path, init) => {
    if (path.endsWith("/participation")) {
      headers.push(new Headers(init.headers).get("X-Tournament-Controller")!);
      return Response.json(status);
    }
    if (path.endsWith("/entries")) {
      entries++;
      status = { ...idle, entered: true };
      return Response.json({});
    }
    if (path.endsWith("/queue")) {
      const body = JSON.parse(String(init.body));
      if (init.method === "POST") {
        tab = body.controllerId;
        status = {
          entered: true,
          status: "waiting",
          controller: "self",
          controllerVersion: 1,
          operationId: body.operationId,
        };
      } else if (init.method === "DELETE") {
        cancelled = body;
        status = { ...idle, entered: true };
      }
      return Response.json({});
    }
    if (path.endsWith("/controller")) {
      claimed = JSON.parse(String(init.body));
      return Response.json({ participation: status, token });
    }
  });
  const assign = spyOn(window.location, "assign").mockImplementation(() => {});
  try {
    show();
    await waitFor("エントリーする");
    expect(goto).toHaveBeenCalledTimes(1);
    click("エントリーする");
    await until(() =>
      Array.from(target.querySelectorAll("button")).some(
        (b) => !b.disabled && b.textContent?.trim() === "対局する",
      ),
    );
    expect(entries).toBe(1);
    click("対局する");
    await waitFor("対戦相手を探しています");
    const saved = JSON.parse(sessionStorage.getItem(queueKey)!);
    expect(saved).toEqual({
      operationId: status.operationId,
      token: expect.stringMatching(/^[a-f0-9]{64}$/),
      controllerVersion: 1,
      hasEnteredRoom: false,
    });
    expect(headers.every((header) => header === tab)).toBeTrue();
    click("取り消す");
    await until(() => cancelled !== undefined && sessionStorage.getItem(queueKey) === null);
    expect(cancelled).toEqual({
      controllerId: tab,
      operationId: saved.operationId,
      controllerVersion: 1,
    });
    click("対局する");
    await waitFor("取り消す");
    status = { ...status, status: "matched", matchId: instanceId, roomId: room.id, instanceId };
    document.dispatchEvent(new Event("visibilitychange"));
    await waitFor("5秒後に自動で入室します。");
    click("入室する");
    await until(() => assign.mock.calls.length === 1);
    expect(claimed).toEqual({
      controllerId: tab,
      operationId: status.operationId,
      takeover: false,
      expectedControllerVersion: 1,
    });
    expect(assign).toHaveBeenCalledWith("/rooms/12345?invite=" + instanceId);
    expect(sessionStorage.getItem("tetraboard:room:12345:membership")).toBe(token);
    expect(sessionStorage.getItem("tetraboard:tournament-room:12345")).toBeNull();
    expect(JSON.parse(sessionStorage.getItem(queueKey)!)).toEqual({
      operationId: status.operationId,
      token,
      controllerVersion: 1,
      hasEnteredRoom: true,
    });
  } finally {
    assign.mockRestore();
  }
});
test("別タブの待機は明示的に引き継ぎ、新しい世代でロビーへ戻る前に取り消す", async () => {
  active();
  const operationId = crypto.randomUUID();
  let status: TournamentParticipation = {
    entered: true,
    status: "waiting",
    controller: "other",
    controllerVersion: 3,
    operationId,
  };
  let firstTab: string | undefined;
  let claim: unknown, deleted: unknown;
  intercept((path, init) => {
    if (path.endsWith("/participation")) {
      firstTab ??= new Headers(init.headers).get("X-Tournament-Controller")!;
      return Response.json(status);
    }
    if (path.endsWith("/controller")) {
      claim = JSON.parse(String(init.body));
      status = { ...status, controller: "self", controllerVersion: 4 };
      return Response.json({ participation: status, token });
    }
    if (path.endsWith("/queue")) {
      deleted = JSON.parse(String(init.body));
      return Response.json({});
    }
  });
  show();
  await waitFor("別のタブでマッチング中");
  click("このタブで続ける");
  await waitFor("取り消す");
  expect(claim).toEqual({
    operationId,
    takeover: true,
    expectedControllerVersion: 3,
    controllerId: expect.not.stringMatching(new RegExp(firstTab!)),
  });
  expect(JSON.parse(sessionStorage.getItem(queueKey)!)).toEqual({
    operationId,
    token,
    controllerVersion: 4,
    hasEnteredRoom: false,
  });
  click("四人将棋ロビーへ");
  await until(() => goto.mock.calls.length === 1);
  expect(deleted).toMatchObject({ operationId, controllerVersion: 4 });
});
test("ゲストの名前を確認してから一度だけエントリーする", async () => {
  active();
  session.current = { status: "signed-out" };
  let guest: typeof account | null = null;
  let body: unknown;
  let entries = 0;
  intercept((path, init) => {
    if (path === "/api/account/session") return Response.json({ user: guest });
    if (path === "/api/account/guest") {
      body = JSON.parse(String(init.body));
      guest = { ...account, ...JSON.parse(String(init.body)), isGuest: true, nameCustomized: true };
      return Response.json(guest, { status: 201 });
    }
    if (path.endsWith("/entries")) {
      entries++;
      return Response.json({});
    }
    if (path.endsWith("/participation")) return Response.json({ ...idle, entered: !!entries });
  });
  show();
  await waitFor("ゲストでエントリー");
  click("ゲストでエントリー");
  click("エントリーする");
  await waitFor("ニックネームを1〜10文字で入力してください。");
  inputValue("てとら");
  const submit = Array.from(target.querySelectorAll("button")).find(
    (b) => b.textContent?.trim() === "エントリーする",
  )!;
  submit.click();
  submit.click();
  await until(() => target.querySelector("dialog") === null && entries === 1);
  expect(body).toEqual({ name: "てとら" });
  expect(session.current).toMatchObject({
    status: "signed-in",
    user: { name: "てとら", isGuest: true },
  });
  await until(() =>
    Array.from(target.querySelectorAll("button")).some(
      (b) => !b.disabled && b.textContent?.trim() === "対局する",
    ),
  );
});
test("チャットの取得失敗から再試行し、送信失敗時には下書きと同じ要求IDを使う", async () => {
  active();
  let reads = 0;
  const posts: { text: string; requestId: string }[] = [];
  intercept((path, init) => {
    if (path === chatPath) {
      if (!reads++) return Response.json({ message: "履歴の取得失敗" }, { status: 503 });
      return Response.json({
        ...chat,
        entered: true,
        messages: [
          {
            id: instanceId,
            senderId: "other",
            senderName: "相手",
            text: "こんにちは",
            sentAtMs: 1,
            own: false,
            avatarUrl: null,
          },
        ],
      });
    }
    if (path.endsWith("/chat")) {
      posts.push(JSON.parse(String(init.body)));
      return posts.length === 1
        ? Response.json({ message: "送信の失敗" }, { status: 503 })
        : Response.json({ message: null, availableAtMs: 0 });
    }
  });
  show();
  await waitFor("履歴の取得失敗");
  click("再試行");
  await waitFor("こんにちは");
  inputValue(" よろしく ");
  expect(sessionStorage.getItem(draftKey)).toBe(" よろしく ");
  click("送信");
  await waitFor("送信の失敗");
  click("送信");
  await until(() => sessionStorage.getItem(draftKey) === "");
  expect(posts).toHaveLength(2);
  expect(posts[0]).toEqual({ text: "よろしく", requestId: expect.any(String) });
  expect(posts[1]).toEqual(posts[0]!);
  expect(reads).toBe(3);
  click("相手の発言の操作");
  click("この人の発言を非表示");
  expect(localStorage.getItem("tetraboard:lobby-chat:hidden")).toBe('["other"]');
  click("発言を表示");
  localStorage.removeItem("tetraboard:lobby-chat:hidden");
});

test("プロフィールの初回設定へ進む前に React と互換の復帰先を保存する", async () => {
  active();
  session.current = { status: "signed-in", user: { ...account, profileCompleted: false } };
  const assign = spyOn(window.location, "assign").mockImplementation(() => {});
  try {
    show();
    await waitFor("エントリーして参加");
    click("エントリーして参加");
    expect(assign).toHaveBeenCalledWith("/account/setup");
    expect(JSON.parse(sessionStorage.getItem("tetraboard:registration-return")!)).toEqual({
      path: "/tournaments/7",
      createdAt: expect.any(Number),
      oauthStarted: true,
      tournamentEntry: 7,
    });
  } finally {
    assign.mockRestore();
  }
});

test("旧ユーザー名で保存された待機の期限切れを通知し、古い資格を残さない", async () => {
  active();
  const old = "tetraboard:tournament:7:me:queue";
  sessionStorage.setItem(
    old,
    JSON.stringify({
      operationId: crypto.randomUUID(),
      token,
      controllerVersion: 1,
      hasEnteredRoom: false,
    }),
  );
  show();
  await waitFor("待機が切れました。");
  expect(sessionStorage.getItem(old)).toBeNull();
  expect(sessionStorage.getItem(queueKey)).toBeNull();
});

test("リロードで同じ世代を引き継いだときも大会ルームの記録を作らない", async () => {
  active();
  const { queueDocumentController: controller } =
    await import("../src/lib/client/QueueDocumentController.ts");
  const reload = spyOn(controller, "isReload").mockReturnValue(true);
  const acquire = spyOn(controller, "acquire").mockResolvedValue(true);
  const assign = spyOn(window.location, "assign").mockImplementation(() => {});
  const operationId = crypto.randomUUID();
  const status = {
    entered: true,
    status: "matched",
    controller: "other",
    controllerVersion: 5,
    operationId,
    roomId: room.id,
    instanceId,
  };
  sessionStorage.setItem(
    queueKey,
    JSON.stringify({ operationId, token, controllerVersion: 5, hasEnteredRoom: false }),
  );
  let claim: unknown;
  intercept((path, init) => {
    if (path.endsWith("/participation")) return Response.json(status);
    if (path.endsWith("/controller")) {
      claim = JSON.parse(String(init.body));
      return Response.json({
        participation: { ...status, controller: "self", controllerVersion: 6 },
        token,
      });
    }
  });
  try {
    show();
    await until(() => assign.mock.calls.length === 1);
    expect(acquire).toHaveBeenCalledWith("7:" + profileId);
    expect(claim).toEqual({
      operationId,
      controllerId: controller.getIdentity(),
      takeover: true,
      expectedControllerVersion: 5,
    });
    expect(sessionStorage.getItem("tetraboard:tournament-room:12345")).toBeNull();
    expect(JSON.parse(sessionStorage.getItem(queueKey)!)).toEqual({
      operationId,
      token,
      controllerVersion: 6,
      hasEnteredRoom: true,
    });
  } finally {
    assign.mockRestore();
    acquire.mockRestore();
    reload.mockRestore();
    controller.forget("7:" + profileId);
  }
});

test("公開 ID が変わっても同じ本人の入室ダイアログを作り直さない", async () => {
  active();
  const { queueDocumentController: controller } =
    await import("../src/lib/client/QueueDocumentController.ts");
  const operationId = crypto.randomUUID();
  const old = "tetraboard:tournament:7:me:queue";
  const saved = JSON.stringify({ operationId, token, controllerVersion: 1, hasEnteredRoom: false });
  sessionStorage.setItem(old, saved);
  controller.remember("7:" + profileId, operationId, 1);
  intercept((path) =>
    path.endsWith("/participation")
      ? Response.json({
          entered: true,
          status: "matched",
          controller: "self",
          controllerVersion: 1,
          operationId,
          roomId: room.id,
          instanceId,
        })
      : undefined,
  );
  try {
    show();
    await waitFor("5秒後に自動で入室します。");
    expect(sessionStorage.getItem(old)).toBeNull();
    expect(sessionStorage.getItem(queueKey)).toBe(saved);
    const dialog = target.querySelector("dialog[open]");
    expect(dialog).not.toBeNull();
    session.current = { status: "signed-in", user: { ...account, username: "renamed" } };
    flushSync();
    expect(target.querySelector("dialog[open]")).toBe(dialog);
  } finally {
    controller.forget("7:" + profileId);
  }
});

test("本人が変わると古い参加状態の要求を中止し、遅れた応答を表示しない", async () => {
  active();
  const response = Promise.withResolvers<Response>();
  let signal: AbortSignal | null | undefined;
  const fallback = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).endsWith("/participation")) {
      signal = init?.signal;
      return response.promise;
    }
    return fallback(input, init);
  }) as typeof fetch;
  show();
  await waitFor("参加状態を確認しています…");
  session.current = { status: "signed-out" };
  flushSync();
  expect(signal?.aborted).toBeTrue();
  response.resolve(Response.json({ ...idle, entered: true }));
  await waitFor("ゲストでエントリー");
  expect(Array.from(target.querySelectorAll("button"), (b) => b.textContent?.trim())).not.toContain(
    "エントリー済み",
  );
});
