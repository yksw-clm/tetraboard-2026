import { shogiImageStore } from "@tetraboard/shogi-ui/images";
import { afterEach, beforeEach, expect, test, spyOn } from "bun:test";
import { flushSync, mount, tick, unmount } from "svelte";
import { session } from "../src/lib/client/session.svelte.ts";
import PlayerAvatar from "../src/lib/components/players/PlayerAvatar.svelte";
import PlayerCard from "../src/lib/components/ui/PlayerCard.svelte";
import MatchReplayPage from "../src/lib/components/room/MatchReplayPage.svelte";
import { mockKit } from "./kit.ts";

mockKit({ state: {} }, { async goto() {} });
const original = globalThis.fetch;
const user = {
  profileId: "player",
  name: "花子",
  profileCompleted: true,
  avatarUrl: null,
  isGuest: false,
};
let target: HTMLDivElement;
let component: ReturnType<typeof mount>;
let requests: string[] = [];
let status: number[];
let sessionStatus = 200;
let sessionUser: typeof user | null;
let chunk401 = false;
let membership = { active: true, viewerRef: "verified", until: null as string | null };
let lookups = 0;
const storageKey = "tetraboard:appearance:v1:player";
beforeEach(() => {
  target = document.createElement("div");
  document.body.append(target);
  session.current = { status: "signed-in", user };
  requests = [];
  membership = { active: true, viewerRef: "verified", until: null };
  lookups = 0;
  status = [];
  sessionStatus = 200;
  sessionUser = user;
  chunk401 = false;
});
afterEach(async () => {
  await unmount(component);
  target.remove();
  localStorage.removeItem(storageKey);
  globalThis.fetch = original;
  session.current = { status: "loading" };
});
async function show(file: string, publicView = true, position: string | null = "0") {
  const { detail, events } = await Bun.file(
    new URL("../../../test-fixtures/matches/" + file + ".json", import.meta.url),
  ).json();
  let match = detail;
  if (file === "standard-shogi-repetition") {
    const players = ["south", "north"].map((side, seat) => ({
      side,
      seat,
      id: "00000000-0000-4000-8000-00000000000" + seat,
      name: side,
      kind: "human",
      avatarUrl: seat === 0 ? "/api/avatars/00000000-0000-4000-8000-000000000001" : null,
    }));
    const replay = JSON.parse(
      JSON.stringify(detail.replay)
        .replaceAll("cpu-south", players[0]!.id)
        .replaceAll("cpu-north", players[1]!.id),
    );
    match = {
      id: "00000000-0000-4000-8000-000000000020",
      roomId: "12345",
      startedAtMs: 1,
      endedAtMs: 2,
      settings: { game: "shogi", timeControl: { mainTimeMs: 300000, byoyomiMs: 30000 } },
      participants: players,
      game: { ...detail.game, players: replay.initial.players },
      replay,
    };
  }
  if (publicView) delete match.selfPlayerId;
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), "https://tetraboard.net");
    if (url.pathname === "/api/account/session")
      return Response.json({ user: sessionUser }, { status: sessionStatus });
    if (url.pathname === "/api/account/supporter") {
      lookups++;
      return Response.json(membership);
    }
    if (!url.pathname.includes("/matches/")) return new Response(null, { status: 404 });
    requests.push(url.pathname + url.search);
    if (url.pathname.endsWith("/replay")) {
      if (chunk401) {
        chunk401 = false;
        return new Response(null, { status: 401 });
      }
      const cursor = Number(url.searchParams.get("cursor"));
      return Response.json({
        matchId: match.id,
        ...match.replay,
        events: events
          .slice(cursor, cursor + 100)
          .map((e: object, i: number) => ("index" in e ? e : { index: i + cursor, event: e })),
        nextCursor: cursor + 100 < events.length ? cursor + 100 : null,
      });
    }
    const code = status.shift() ?? 200;
    return Response.json({ match }, { status: code });
  }, original);
  component = mount(MatchReplayPage, {
    target,
    props: { matchId: match.id, position, publicView },
  });
  flushSync();
  return match;
}
async function waitFor(selector: string) {
  for (let n = 0; n < 100; n++) {
    flushSync();
    if (target.querySelector(selector)) return;
    await Bun.sleep(5);
  }
  throw new Error(selector + " " + target.textContent?.slice(0, 100) + " " + requests.join(","));
}
const button = (label: string) =>
  target.querySelector<HTMLButtonElement>('button[aria-label="' + label + '"]')!;
const click = (label: string) => flushSync(() => button(label).click());
const textButton = (label: string) =>
  [...target.querySelectorAll("button")].find((b) => b.textContent?.trim() === label)!;
const replay = '[aria-label="棋譜"]';
for (const file of [
  "gomoku-on-five",
  "four-gomoku-singles-ranked",
  "four-gomoku-doubles-elimination",
  "reversi-standard-draw",
  "reversi-doubles-normal",
  "reversi-singles-elimination",
  "shogi-singles",
  "shogi-doubles",
  "standard-shogi-repetition",
]) {
  test(file + " の局面、回転、結果と投稿リンク", async () => {
    const match = await show(file);
    await waitFor(replay);
    const count = requests.length;
    const label = () => target.querySelector('[aria-haspopup="listbox"]')?.textContent?.trim();
    expect(label()).toBe("開始局面");
    expect(button("棋譜を1つ戻る").disabled).toBe(true);
    click("棋譜を1つ進む");
    const selected = label();
    expect(selected).not.toBe("開始局面");
    expect(target.querySelector('a[href$="&position=1"]')).not.toBeNull();
    const rotate = "盤面を時計回りに" + (match.participants.length === 4 ? "90" : "180") + "度回転";
    const icon = button(rotate).querySelector("svg")!;
    expect(icon.getAttribute("width")).toBe("22");
    expect(icon.getAttribute("height")).toBe("22");
    expect(icon.getAttribute("stroke-width")).toBe("1.8");
    expect(icon.classList.contains("size-[22px]")).toBe(false);
    click(rotate);
    expect(label()).toBe(selected);
    expect(target.querySelector('input[type="range"]')).toBeNull();
    expect(button("棋譜の最初へ")).toBeNull();
    expect(button("棋譜の最後へ")).toBeNull();
    const choices = target.querySelectorAll<HTMLButtonElement>('[role="option"]');
    const popup = choices[0]!.closest<HTMLElement>("[popover]")!;
    popup.hidePopover = () => {};
    flushSync(() => choices[choices.length - 1]!.click());
    expect(button("棋譜を1つ進む").disabled).toBe(true);
    const badges = target.querySelectorAll(
      '[data-testid="player-time-slot"] > .chip.chip--sm[data-slot="chip"]',
    );
    expect(target.querySelectorAll('[data-testid="player-time-slot"]')).toHaveLength(
      match.participants.length,
    );
    if (
      match.settings.game.endsWith("shogi") ||
      file === "four-gomoku-singles-ranked" ||
      file === "reversi-singles-elimination"
    )
      expect(badges.length).toBeGreaterThan(0);
    if (match.settings.game === "reversi" || match.settings.game === "gomoku")
      expect(badges).toHaveLength(0);
    for (const badge of badges) {
      expect(badge.classList.contains("[@container(max-width:160px)]:px-[3px]")).toBe(true);
      expect(
        badge.classList.contains(
          match.settings.game.endsWith("shogi")
            ? "text-[clamp(7px,4cqw,11px)]"
            : "text-[clamp(8px,5cqw,12px)]",
        ),
      ).toBe(true);
      expect(badge.querySelector('.chip__label[data-slot="chip-label"]')?.textContent).toBeTruthy();
      expect(badge.parentElement?.previousElementSibling?.getAttribute("data-testid")).toBe(
        "player-score-slot",
      );
    }
    flushSync(() => choices[1]!.click());
    expect(label()).toBe(selected);
    const cards = target.querySelectorAll('div.card.card--default[data-testid="player-card"]');
    expect(cards).toHaveLength(match.participants.length);
    expect([...cards].some((card) => card.getAttribute("aria-label")?.includes("、ホスト"))).toBe(
      true,
    );
    expect(target.querySelector('[title="ホスト"] svg')?.getAttribute("stroke-width")).toBe("1.8");
    if (!match.settings.game.endsWith("shogi")) {
      const stones = target.querySelectorAll('[data-testid="player-stone-count"] > .stone');
      expect(stones).toHaveLength(cards.length);
      for (const stone of stones) {
        expect(stone.classList.contains("shadow-[inset_0_-1px_2px_#0002]")).toBe(true);
      }
      if (match.settings.game.endsWith("reversi")) {
        const boardStone = target.querySelector(".reversi-board .stone[data-board-piece]")!;
        expect(boardStone.classList.contains("shadow-[inset_0_-1px_2px_#0002]")).toBe(false);
      }
    }
    for (const card of cards) {
      expect(card.getAttribute("aria-label")).toBeTruthy();
      const trigger = 'button.button.button--md.button--primary[data-slot="button"]';
      const name = card.querySelector('[data-testid="player-name"] ' + trigger);
      const avatar = card.querySelector('[data-testid="player-avatar-slot"] > ' + trigger);
      const nameLine = name!.parentElement!.classList;
      if (match.settings.game === "shogi") {
        expect(nameLine.contains("text-base")).toBe(true);
        expect(nameLine.contains("[@media(max-width:767px)]:text-sm")).toBe(true);
        expect(nameLine.contains("leading-[1.3]")).toBe(false);
      } else {
        expect(nameLine.contains("text-sm")).toBe(true);
        expect(nameLine.contains("leading-[1.3]")).toBe(true);
      }
      expect(name?.classList.contains("h-auto")).toBe(true);
      expect(avatar?.classList.contains("size-full")).toBe(true);
      expect(avatar?.classList.contains("h-auto")).toBe(false);
      expect(name?.getAttribute("aria-label")).toBe(name?.textContent?.trim() + "のプレイヤー情報");
      expect(avatar?.getAttribute("aria-label")).toBe(name?.getAttribute("aria-label"));
      expect(
        avatar
          ?.querySelector('.avatar.avatar--md[data-testid="player-avatar"]')
          ?.getAttribute("aria-hidden"),
      ).toBe("true");
      if (match.settings.game.endsWith("shogi")) {
        const seat = card.closest<HTMLElement>("[data-board-position]")!;
        expect(card.classList.contains("[grid-area:" + seat.dataset.boardPosition + "]")).toBe(
          true,
        );
        expect(seat.querySelectorAll('[data-testid="shogi-hand"]')).toHaveLength(
          match.settings.game === "shogi" ? 1 : 2,
        );
      }
    }
    flushSync(() => textButton("結果").click());
    const result = target.querySelector('[aria-label="対局結果の詳細"]')!;
    for (const player of match.participants) expect(result.textContent).toContain(player.name);
    if (match.settings.game === "four-shogi")
      expect(result.querySelectorAll('[aria-label="撃破したプレイヤー"]').length).toBe(4);
    expect(requests.length).toBe(count);
  });
}
test("本人の分割棋譜で401を受けたら、確認して一度だけ再取得する", async () => {
  chunk401 = true;
  const match = await show("shogi-singles", false, null);
  await waitFor(replay);
  expect(
    requests.filter((path) => path === "/api/account/matches/" + match.id + "?includeMatchKind=1")
      .length,
  ).toBe(2);
  expect(target.querySelector('[aria-label="このゲームを遊ぶ"]')).toBeNull();
  expect(button("棋譜を1つ進む").disabled).toBe(true);
  flushSync(() => textButton("ルーム").click());
  expect(target.querySelector('a[href="/account"]')).not.toBeNull();
});
test("本人以外の404では再試行を出さない", async () => {
  status = [404];
  await show("shogi-singles", false);
  await waitFor('[role="alert"]');
  expect(target.textContent).toContain("この棋譜は閲覧できません");
  expect(textButton("再試行")).toBeUndefined();
});
test("二度目の401は手動の再試行に戻す", async () => {
  status = [401, 401];
  await show("reversi-singles-normal", false);
  await waitFor('[role="alert"]');
  expect(requests.length).toBe(2);
  flushSync(() => textButton("再試行").click());
  await waitFor(replay);
  expect(requests.length).toBe(3);
});
test("セッション確認失敗の後、再試行で復帰する", async () => {
  status = [401];
  sessionStatus = 503;
  await show("reversi-singles-normal", false);
  await waitFor('[role="alert"]');
  expect(target.textContent).toContain("ログイン状態を確認できません");
  sessionStatus = 200;
  flushSync(() => textButton("再試行").click());
  await waitFor(replay);
});
test("セッション喪失を確認するとログインへ履歴を置換する", async () => {
  const replace = spyOn(window.history, "replaceState").mockImplementation(() => {});
  const reload = spyOn(window.location, "reload").mockImplementation(() => {});
  try {
    status = [401];
    sessionUser = null;
    await show("reversi-singles-normal", false);
    for (let n = 0; n < 30 && !reload.mock.calls.length; n++) await Bun.sleep(5);
    expect(replace).toHaveBeenCalledWith({ usr: { sessionLost: true } }, "", "/login");
    expect(target.querySelector(replay)).toBeNull();
  } finally {
    replace.mockRestore();
    reload.mockRestore();
  }
});

test("未ログインなら本人棋譜を取得せずログインへ戻す", async () => {
  const replace = spyOn(window.history, "replaceState").mockImplementation(() => {});
  const reload = spyOn(window.location, "reload").mockImplementation(() => {});
  try {
    session.current = { status: "signed-out" };
    await show("reversi-singles-normal", false);
    expect(replace).toHaveBeenCalledWith({ usr: { sessionLost: false } }, "", "/login");
    expect(requests).toHaveLength(0);
  } finally {
    replace.mockRestore();
    reload.mockRestore();
  }
});

test("本人が切り替わったら前の人の盤を取り下げる", async () => {
  await show("reversi-singles-normal", false);
  await waitFor(replay);
  status = [404];
  flushSync(() => {
    session.current = { status: "signed-in", user: { ...user, profileId: "other" } };
  });
  expect(target.querySelector(replay)).toBeNull();
  await waitFor('[role="alert"]');
  expect(requests).toHaveLength(2);
});

test("自動パスを指定して開始し、回転後も手を戻せる", async () => {
  await show("reversi-doubles-normal", true, "37");
  await waitFor(replay);
  const slot = () =>
    target
      .querySelector('[data-testid="player-card"]')
      ?.className.match(/\[grid-area:(\w+)\]/)?.[1];
  expect(target.querySelector('[aria-haspopup="listbox"]')?.textContent?.trim()).toBe("黒 パス");
  expect(slot()).toBe("bottom");
  click("盤面を時計回りに90度回転");
  expect(slot()).toBe("left");
  click("棋譜を1つ戻る");
  expect(slot()).toBe("left");
  expect(target.querySelector('a[href$="&position=36"]')).not.toBeNull();
});

test("公開棋譜の503は再試行でき、401でも本人確認を開始しない", async () => {
  status = [503, 401];
  await show("gomoku-on-five");
  await waitFor('[role="alert"]');
  await waitFor("main > a + button");
  textButton("不具合・ご意見").click();
  await waitFor("dialog[open] select");
  const kind = target.querySelector<HTMLSelectElement>("dialog[open] select")!;
  kind.value = "bug";
  flushSync(() => kind.dispatchEvent(new Event("change", { bubbles: true })));
  expect(target.querySelector("dialog[open] details")?.textContent).toContain(
    "画面：error ／ 対象：all",
  );
  target.querySelector<HTMLButtonElement>('dialog[open] button[aria-label="閉じる"]')!.click();
  await tick();
  flushSync(() => textButton("再試行").click());
  await waitFor("main > button:first-of-type:not([disabled])");
  expect(requests).toHaveLength(2);
  expect(target.querySelector('[role="alert"]')).not.toBeNull();
});

test("PCは局面操作を盤の下の状況カードから分ける", async () => {
  const media = window.matchMedia("(min-width: 1280px)");
  Object.defineProperty(media, "matches", { value: true });
  const mock = spyOn(window, "matchMedia").mockReturnValue(media);
  try {
    await show("reversi-singles-normal");
    await waitFor(replay);
    const status = target.querySelector('[aria-label="対局状況"]')!;
    expect(status.contains(button("盤面を時計回りに90度回転"))).toBe(true);
    expect(status.querySelector(replay)).toBeNull();
    expect(target.querySelectorAll(replay)).toHaveLength(1);
    expect(target.querySelector('[aria-label="ルーム"] h1')?.textContent).toBe("ルーム情報");
    const chat = target.querySelector('[aria-label="チャット"] > .card');
    expect(chat?.querySelector(":scope > h2 + p")?.textContent).toBe(
      "棋譜閲覧ではチャットを利用できません。",
    );
    const roomNumber = target.querySelector(
      '[aria-label="ルーム"] .chip.chip--sm[data-slot="chip"]',
    );
    expect(roomNumber?.textContent).toBe("#12345");
    expect(roomNumber?.childElementCount).toBe(0);
    expect(roomNumber?.classList.contains("bg-surface-muted")).toBe(true);
    expect(
      target.querySelectorAll('[data-testid="player-avatar"][title="CPU"] .avatar__fallback'),
    ).toHaveLength(2);
    const preferences = button("表示・サウンド設定");
    expect(preferences.className).toContain("size-6");
    expect(
      preferences.closest(".card")?.querySelector("h1")?.parentElement?.nextElementSibling?.tagName,
    ).toBe("DL");
    expect(preferences.querySelector("path")?.getAttribute("d")).toContain("M9.43");
    expect(textButton("結果").className).toContain("[@media(min-width:1280px)]:min-w-16");
    const controls = target.querySelector("div.card.card--default" + replay)!;
    expect(controls.classList.contains("w-[310px]")).toBe(true);
    expect(controls.querySelector(".select__trigger")?.className).toContain("h-[34px]");
    expect(controls.querySelector(".select__trigger")?.className).not.toContain("min-h-11");
    expect(controls.querySelectorAll("button:not([role=option])")).toHaveLength(3);
    expect(target.querySelectorAll("[data-with-status] > [data-testid=player-card]")).toHaveLength(
      4,
    );
  } finally {
    mock.mockRestore();
  }
});

test("公開棋譜の不正なIDは通信せず400の案内を表示する", async () => {
  component = mount(MatchReplayPage, {
    target,
    props: { matchId: "bad", publicView: true, position: null },
  });
  await waitFor('[role="alert"]');
  expect(target.textContent).toContain("棋譜のURLが正しくありません。");
  expect(textButton("再試行")).toBeUndefined();
});

test("スマホの盤、ルーム、対局状況はタブのグリッドを共有し、局面を保つ", async () => {
  const native = window.matchMedia.bind(window);
  const mock = spyOn(window, "matchMedia").mockImplementation((query) => {
    const media = native(query);
    Object.defineProperty(media, "matches", { value: query.includes("max-width") });
    return media;
  });
  try {
    await show("reversi-standard-draw");
    await waitFor(replay);
    const tabs = target.querySelector<HTMLElement>("main > div.tabs")!;
    expect(tabs.className).toContain("grid-rows-[minmax(0,1fr)_auto_auto]");
    const list = tabs.querySelector('[role="tablist"][aria-label="ルームの表示"]')!;
    expect(list.className).toContain("row-start-3");
    expect(list.querySelectorAll('[role="tab"]')).toHaveLength(2);
    const panel = tabs.querySelector<HTMLElement>('[role="tabpanel"]:not([hidden])')!;
    expect(panel.className).toContain("[container-type:size]");
    const board = panel.querySelector(".reversi-board")!;
    expect(board).not.toBeNull();
    expect(
      board.parentElement!.querySelectorAll(':scope > [data-testid="player-card"]'),
    ).toHaveLength(2);
    const status = tabs.querySelector('[aria-label="対局状況"]')!;
    expect(status.parentElement).toBe(tabs);
    expect(status.className).toContain("h-12");
    expect(status.querySelector(".select__trigger")?.className).toContain("h-[38px]");
    expect(textButton("結果").className).toContain("[@media(max-width:767px)]:min-w-16");
    click("棋譜を1つ進む");
    click("盤面を時計回りに180度回転");
    flushSync(() => textButton("ルーム").click());
    expect(panel.hidden).toBe(true);
    expect(tabs.querySelector('[role="tabpanel"]:not([hidden]) h1')?.textContent).toBe(
      "ルーム情報",
    );
    flushSync(() => textButton("盤面").click());
    expect(panel.hidden).toBe(false);
    expect(panel.querySelector(".reversi-board")).toBe(board);
    expect(target.querySelector('a[href$="&position=1"]')).not.toBeNull();
    expect(panel.querySelector("[data-testid=player-card]")?.className).toContain(
      "[grid-area:top]",
    );
  } finally {
    mock.mockRestore();
  }
});

test("会員のリバーシの外観を盤とカードに反映し、別のゲームの設定は保つ", async () => {
  localStorage.setItem(storageKey, JSON.stringify({ reversi: "walnut", shogi: "dark" }));
  session.current = { status: "signed-in", user: { ...user, viewerRef: "verified" } };
  await show("reversi-standard-draw");
  await waitFor('.reversi-board[role="group"][data-reversi-appearance="walnut"]');
  expect(
    target.querySelectorAll('[data-testid=player-stone-count][data-reversi-appearance="walnut"]'),
  ).toHaveLength(2);
  flushSync(() => textButton("ルーム").click());
  click("表示・サウンド設定");
  await waitFor('input[value="slate"]');
  flushSync(() => target.querySelector<HTMLInputElement>('input[value="slate"]')!.click());
  expect(JSON.parse(localStorage.getItem(storageKey)!)).toEqual({
    reversi: "slate",
    shogi: "dark",
  });
  expect(target.querySelector(".reversi-board")?.getAttribute("data-reversi-appearance")).toBe(
    "slate",
  );
  membership.active = false;
  document.dispatchEvent(new Event("visibilitychange"));
  await waitFor('.reversi-board[role="group"][data-reversi-appearance="classic"]');
  expect(lookups).toBe(2);
  expect(target.querySelectorAll('input[value="slate"]')).toHaveLength(0);
});

for (const reason of ["expired", "other", "inactive"]) {
  test("資格を確認できない時は保存した外観を適用しない " + reason, async () => {
    localStorage.setItem(storageKey, JSON.stringify({ reversi: "walnut" }));
    session.current = { status: "signed-in", user: { ...user, viewerRef: "verified" } };
    if (reason === "expired") membership.until = new Date(0).toISOString();
    if (reason === "other") membership.viewerRef = "other";
    if (reason === "inactive") membership.active = false;
    await show("reversi-singles-normal");
    await waitFor('.reversi-board[role="group"][data-reversi-appearance="classic"]');
    expect(lookups).toBe(1);
  });
}

test("四人五目並べの盤に会員の五目並べの配色を使う", async () => {
  localStorage.setItem(storageKey, JSON.stringify({ gomoku: "indigo" }));
  session.current = { status: "signed-in", user: { ...user, viewerRef: "verified" } };
  await show("four-gomoku-doubles-elimination");
  await waitFor('[role="group"] rect[fill="#20364c"]');
  expect(lookups).toBe(1);
});

test("将棋の着せ替えでは画像の準備後に盤と駒を切り替える", async () => {
  // 他の盤のテストで準備中のまま保持される画像も、ここではデコード済みとする。
  const prepare = spyOn(shogiImageStore, "prepare").mockResolvedValue(undefined);
  const status = spyOn(shogiImageStore, "getStatus").mockReturnValue("ready");
  try {
    localStorage.setItem(storageKey, JSON.stringify({ shogi: "dark" }));
    session.current = { status: "signed-in", user: { ...user, viewerRef: "verified" } };
    await show("standard-shogi-repetition");
    await waitFor('[data-testid="shogi-board"] img[src*="dark"]');
    expect(
      target.querySelector<HTMLElement>('[data-testid="shogi-board"]')?.style.backgroundImage,
    ).toBe("");
  } finally {
    prepare.mockRestore();
    status.mockRestore();
  }
});

test("盤を隠した間に資格確認の時刻を過ぎたら、盤に戻る時に再確認する", async () => {
  const clock = spyOn(performance, "now").mockReturnValue(100);
  try {
    localStorage.setItem(storageKey, JSON.stringify({ reversi: "slate" }));
    session.current = { status: "signed-in", user: { ...user, viewerRef: "verified" } };
    await show("reversi-standard-draw");
    await waitFor('.reversi-board[data-reversi-appearance="slate"]');
    flushSync(() => textButton("ルーム").click());
    membership.active = false;
    clock.mockReturnValue(60_101);
    expect(lookups).toBe(1);
    flushSync(() => textButton("盤面").click());
    await waitFor('.reversi-board[data-reversi-appearance="classic"]');
    expect(lookups).toBe(2);
  } finally {
    clock.mockRestore();
  }
});

test("公開棋譜の案内はゲーム名と本文を別のテキストノードにする", async () => {
  await show("four-gomoku-singles-ranked");
  await waitFor(replay);
  const message = target.querySelector('[aria-label="このゲームを遊ぶ"] > p')!;
  expect(
    [...message.childNodes].filter((node) => node.nodeType === 3).map((node) => node.textContent),
  ).toEqual(["四人五目並べ", "は登録なしで、ブラウザからすぐ遊べます。"]);
});

test("対局者の秒読みも順位と同じ枠に表示する", () => {
  component = mount(PlayerCard, {
    target,
    props: { name: "花子", clock: { text: "0:05", byoyomi: true, urgent: true } },
  });
  const slot = target.querySelector('[data-testid="player-time-slot"]')!;
  expect(slot.classList.contains("h-[22px]")).toBe(true);
  expect(slot.querySelector('[aria-label="秒読み 0:05"]')?.className).toContain("text-[#b82733]");
});

test("対局者の画像と代替アイコンはプロフィールボタンの読み上げに重ねない", async () => {
  await show("standard-shogi-repetition");
  await waitFor(replay);
  const avatar = target.querySelector('[data-side="south"] [data-testid="player-avatar"]')!;
  for (const name of [
    "min-w-0",
    "min-h-0",
    "aspect-square",
    "bg-[#e1e6e3]",
    "text-[#7a8880]",
    "size-full",
  ])
    expect(avatar.classList.contains(name)).toBe(true);
  const image = avatar.querySelector("img.avatar__image")!;
  expect(image.getAttribute("alt")).toBe("");
  flushSync(() => image.dispatchEvent(new Event("error")));
  expect(avatar.querySelectorAll(".avatar__fallback svg")).toHaveLength(1);
  expect(avatar.getAttribute("aria-hidden")).toBe("true");
});

test("対局者カード以外のアバターは既存の色と代替テキストを保つ", () => {
  component = mount(PlayerAvatar, {
    target,
    props: {
      appearance: { kind: "human", avatarUrl: "/api/avatars/00000000-0000-4000-8000-000000000001" },
      label: "花子のアイコン",
      class: "size-9",
    },
  });
  const avatar = target.querySelector(".avatar.bg-surface-hover.text-ink")!;
  expect(avatar.hasAttribute("aria-hidden")).toBe(false);
  expect(avatar.querySelector("img")?.alt).toBe("花子のアイコン");
});
