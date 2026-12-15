import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { mount, unmount, flushSync, tick, type ComponentProps } from "svelte";
import { avatarPresets, roomTimeControl, type AccountProfile } from "@tetraboard/protocol";
import { gameIds, gameCatalog } from "@tetraboard/protocol/games";
import { legalAcknowledgement, legalVersion } from "@tetraboard/protocol/legal-consent";
import { funnelEventContract } from "@tetraboard/protocol/funnel-events";
import Dialog from "../src/lib/components/lobby/RoomEntryDialog.svelte";
import { loadSession, session } from "../src/lib/client/session.svelte.ts";
import { newDraft, submitRoom, type Submission } from "../src/lib/client/roomEntry.ts";
const profile = {
  profileId: "00000000-0000-4000-8000-000000000002",
  name: "太郎",
  username: "taro",
  avatarUrl: null,
  profileCompleted: true,
};
const avatarPresetId = avatarPresets[0]!.id;
const guest = {
  ...profile,
  isGuest: true,
  nameCustomized: true,
  avatarPresetId,
  profileId: "e1df3e74-a0a5-4dc1-98b3-5bac6f433a01",
};
const account = { ...profile, viewerRef: "same" };
const guestSession = { ...guest, entryRef: "same" };
function accountResponse(name = profile.name) {
  return Response.json(
    { user: { ...profile, name } },
    { headers: { "X-Supporter-Viewer-Ref": account.viewerRef } },
  );
}
function guestResponse(user: AccountProfile = guest) {
  return Response.json(
    { user },
    { headers: { "X-Room-Entry-Session-Ref": guestSession.entryRef } },
  );
}
const instanceId = "00000000-0000-4000-8000-000000000010";
const playerId = "00000000-0000-4000-8000-000000000001";
const token = "a".repeat(64);
const membership = { playerId, role: "host", token };
const room = {
  id: "12345",
  instanceId,
  status: "waiting",
  settings: { game: "four-reversi", mode: "singles", timeControl: roomTimeControl },
  publicUpdatedAtMs: 1790899200000,
  lastActivityAtMs: 1790899200000,
  players: [
    {
      id: playerId,
      name: "太郎",
      kind: "human",
      ready: false,
      color: null,
      reconnectDeadline: null,
    },
  ],
  game: null,
  clock: null,
  lastRound: null,
};
const snapshot = {
  room: { ...room, roundId: null, positionRevision: 0 },
  presence: { hostPlayerId: playerId, connectedPlayerIds: [] },
  serverNowMs: 1790899200000,
  stampsSupported: true,
};
const headers = { "Content-Type": "application/json", "X-Legal-Consent": legalVersion };
const active = () => true;
const requests: { url: string; init: RequestInit; body: unknown }[] = [];
const events: unknown[] = [];
const responses: (Response | (() => Promise<Response>))[] = [];
function deferResponse() {
  const requested = Promise.withResolvers<void>();
  const response = Promise.withResolvers<Response>();
  responses.push(() => {
    requested.resolve();
    return response.promise;
  });
  return { requested: requested.promise, resolve: response.resolve, reject: response.reject };
}
const original = globalThis.fetch;
const cleanup: (() => void)[] = [];
const respond = (body: unknown, status = 200) => responses.push(Response.json(body, { status }));
const sessionUrl = "/api/account/session";
const createUrl = "/api/rooms";
const joinUrl = "/api/rooms/12345/players";
const storageKey = "tetraboard:room:12345:membership";
function input(changes: Partial<Submission> = {}): Submission {
  return {
    ...newDraft(),
    intent: "create",
    game: "four-reversi",
    name: " 太郎 ",
    avatarPresetId,
    roomCode: "12345",
    editedRoomName: "練習",
    roomName: "練習",
    ...changes,
  };
}
let now = 0;
beforeEach(() => {
  // 別のテストで送ったイベントを1分あたりの上限に含めません。
  now = Math.max(performance.now(), now) + 61_000;
  const clock = spyOn(performance, "now").mockReturnValue(now);
  cleanup.push(() => clock.mockRestore());
  Object.defineProperty(navigator, "sendBeacon", { configurable: true, value: undefined });
  cleanup.push(() => {
    Reflect.deleteProperty(navigator, "sendBeacon");
  });
  session.current = { status: "signed-out" };
  window.localStorage.clear();
  sessionStorage.clear();
  events.length = requests.length = responses.length = 0;
  globalThis.fetch = Object.assign(
    async (url: RequestInfo | URL, init: RequestInit = {}) => {
      const body = init.body ? JSON.parse(String(init.body)) : undefined;
      if (String(url) === funnelEventContract.url) {
        events.push(body);
        return new Response();
      }
      requests.push({ url: String(url), init, body });
      const response = responses.shift();
      return typeof response === "function"
        ? response()
        : (response ?? new Response(null, { status: 500 }));
    },
    { preconnect: original.preconnect },
  );
});
afterEach(() => {
  globalThis.fetch = original;
  for (const remove of cleanup.splice(0)) remove();
});
function render(props: Partial<ComponentProps<typeof Dialog>> = {}) {
  const target = document.createElement("div");
  document.body.append(target);
  const component = mount(Dialog, {
    target,
    props: { game: "four-reversi", intent: "create", onclose: () => {}, ...props },
  });
  cleanup.push(() => {
    void unmount(component);
    target.remove();
  });
  flushSync();
  return target;
}
function enter(node: HTMLInputElement, value: string) {
  flushSync(() => {
    node.value = value;
    node.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
function submit(target: HTMLElement) {
  flushSync(() =>
    target
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
}
test("ゲストを作成してCookieを読み戻し、ルーム名と同意を送ってホストの席を保存する", async () => {
  respond({ user: null });
  respond(guest, 201);
  responses.push(
    Response.json({ user: guest }, { headers: { "X-Room-Entry-Session-Ref": "created" } }),
  );
  respond({ room, membership }, 201);
  const result = await submitRoom(input(), active);
  expect(requests.map((r) => r.url)).toEqual([
    sessionUrl,
    "/api/account/guest",
    sessionUrl,
    createUrl,
  ]);
  expect(requests[1]).toMatchObject({
    init: { method: "POST", headers, credentials: "same-origin", cache: "no-store" },
    body: { name: "太郎", avatarPresetId },
  });
  expect(requests[3]!.init.headers).toEqual(headers);
  expect(requests[3]!.body).toEqual({
    name: "太郎",
    roomName: "練習",
    mode: "singles",
    quickPlay: false,
    timeControl: roomTimeControl,
  });
  expect(session.current).toMatchObject({
    status: "signed-in",
    user: { nameCustomized: true, profileId: guest.profileId, entryRef: "created" },
  });
  expect(result.path).toBe("/rooms/12345");
  expect(sessionStorage.getItem(storageKey)).toBe(token);
  expect(window.localStorage.getItem("tetraboard:guest-name")).toBe("太郎");
  expect(events).toEqual([
    { name: "entry_submitted", intent: "create", game: "four-reversi" },
    {
      name: "room_created",
      intent: "create",
      game: "four-reversi",
      roomInstanceId: instanceId,
      cpus: 0,
    },
  ]);
});
test("一覧参加では世代を確認し、期限切れの資格だけを破棄して参加する", async () => {
  session.current = { status: "signed-in", user: account };
  sessionStorage.setItem(storageKey, "b".repeat(64));
  responses.push(accountResponse());
  respond(snapshot);
  respond({ error: "unauthorized" }, 401);
  respond({ room, membership: { ...membership, role: "player" } });
  const result = await submitRoom(
    input({ intent: "join", instanceId, avatarPresetId: undefined }),
    active,
  );
  expect(requests.map((r) => r.url)).toEqual([
    sessionUrl,
    "/api/rooms/12345?stamps=1&eliminatedHands=1",
    "/api/rooms/12345/me",
    joinUrl,
  ]);
  expect(requests[2]!.init.headers).toEqual({ Authorization: "Bearer " + "b".repeat(64) });
  expect(requests[3]!.body).toEqual({ instanceId });
  expect(requests[3]!.init).toMatchObject({ method: "POST", headers });
  expect(result.path).toBe("/rooms/12345");
  expect(events.at(-1)).toEqual({
    name: "room_joined",
    intent: "join",
    game: "four-reversi",
    roomInstanceId: instanceId,
  });
});
test("番号参加の失敗理由を表示し、作成したゲストを再送時に使う", async () => {
  respond({ user: null });
  respond({ user: null });
  respond(guest, 201);
  responses.push(guestResponse());
  respond({ error: "room_full" }, 409);
  const result = await submitRoom(input({ intent: "join" }), active);
  expect(requests.map((r) => r.url)).toEqual([
    sessionUrl,
    sessionUrl,
    "/api/account/guest",
    sessionUrl,
    joinUrl,
  ]);
  expect(requests[4]!.body).toEqual({ name: "太郎" });
  expect(result.message).toContain("満室");
  expect(events.at(-1)).toMatchObject({ name: "entry_failed", reason: "room_full" });
  responses.push(guestResponse());
  respond({ error: "account_seated" }, 409);
  expect(
    (await submitRoom(input({ intent: "join", avatarPresetId: undefined }), active)).message,
  ).toContain("既にルーム");
  expect(requests.slice(5).map((r) => r.url)).toEqual([sessionUrl, joinUrl]);
  expect(requests[6]!.body).toEqual({});
});
test("作成の入力検査、アイコンの変更、送信中の再操作禁止と失敗表示", async () => {
  const wait = Promise.withResolvers<{ message: string }>();
  const sent: Submission[] = [];
  const target = render({
    submit: async (value) => {
      sent.push(value);
      return wait.promise;
    },
  });
  const [nickname, title] = target.querySelectorAll("input");
  const button = target.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const shuffle = target.querySelector<HTMLButtonElement>(
    '[aria-label="アイコンをランダムに変更"]',
  )!;
  const image = target.querySelector("img")!;
  const previous = image.src;
  flushSync(() => shuffle.click());
  expect(image.src).not.toBe(previous);
  expect(target.textContent).toContain("に変更しました。");
  enter(nickname!, "太郎");
  expect(title!.value).toBe("太郎の部屋");
  enter(title!, "https://example.com");
  expect(target.textContent).toContain("ルーム名にURLは使えません。");
  expect(button.disabled).toBe(true);
  submit(target);
  expect(sent).toHaveLength(0);
  enter(title!, "あ".repeat(21));
  expect(button.disabled).toBe(true);
  enter(title!, " 空き部屋 ");
  enter(nickname!, "花子");
  expect(title!.value).toBe(" 空き部屋 ");
  flushSync(() => target.querySelector<HTMLInputElement>('input[value="doubles"]')!.click());
  submit(target);
  submit(target);
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ roomName: "空き部屋", name: "花子", mode: "doubles" });
  expect(
    button.disabled &&
      shuffle.disabled &&
      nickname!.disabled &&
      target.querySelector<HTMLButtonElement>('[aria-label="閉じる"]')!.disabled,
  ).toBe(true);
  wait.resolve({ message: "失敗" });
  await wait.promise;
  await tick();
  flushSync();
  expect(target.textContent).toContain("失敗");
  expect(button.disabled).toBe(false);
  expect(events).toEqual([{ name: "entry_opened", game: "four-reversi", intent: "create" }]);
});
test("部屋番号、保存領域、時間、名前を検査して失敗理由だけを記録する", async () => {
  expect(
    (await submitRoom(input({ intent: "join", roomCode: "１２３４５" }), active)).message,
  ).toContain("5桁");
  expect(events.at(-1)).toEqual({
    name: "entry_failed",
    intent: "join",
    game: "four-reversi",
    reason: "invalid_room_code",
  });
  const storage = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage")!;
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    get() {
      throw new Error();
    },
  });
  try {
    expect((await submitRoom(input(), active)).message).toContain("保存できません");
    expect(events.at(-1)).toMatchObject({ reason: "storage_unavailable" });
  } finally {
    Object.defineProperty(globalThis, "sessionStorage", storage);
  }
  await submitRoom(input({ timeControl: { mainTimeMs: 0, byoyomiMs: 0 } }), active);
  expect(requests).toHaveLength(0);
  respond({ user: null });
  expect((await submitRoom(input({ name: "" }), active)).message).toContain("1〜10文字");
  expect(events.at(-1)).toMatchObject({ reason: "invalid_name" });
  expect(requests).toHaveLength(1);
});
test("別世代のルームに参加せず、同じ世代で有効な席だけを再利用する", async () => {
  sessionStorage.setItem(storageKey, token);
  respond({ user: null });
  respond(snapshot);
  const result = await submitRoom(input({ intent: "join", instanceId: playerId }), active);
  expect(result.message).toContain("閉鎖");
  expect(events.at(-1)).toMatchObject({ reason: "room_changed" });
  expect(requests).toHaveLength(2);
  respond({ user: null });
  respond(snapshot);
  respond({ playerId, role: "host", accountLinked: true });
  expect(await submitRoom(input({ intent: "join", instanceId }), active)).toEqual({
    path: "/rooms/12345",
  });
  expect(requests).toHaveLength(5);
  expect(newDraft().name).toBe("");
});
test("ゲストのCookieを読み戻せないと作成せず、ログイン失効でもゲストを作らない", async () => {
  respond({ user: null });
  respond(guest, 201);
  respond({ user: null });
  expect((await submitRoom(input(), active)).message).toContain("Cookie");
  expect(requests).toHaveLength(3);
  responses.push(accountResponse());
  await loadSession();
  respond({ user: null });
  expect(await submitRoom(input(), active)).toEqual({});
  expect(session.current).toEqual({ status: "signed-out" });
  expect(requests.slice(3).map((r) => r.url)).toEqual([sessionUrl, sessionUrl]);
});
test("6ゲームの作成と参加に公開の説明、規約、プロフィールと固有の設定を表示する", () => {
  for (const game of gameIds) {
    for (const intent of ["create", "join"] as const) {
      for (const user of [null, account, guestSession]) {
        session.current = user ? { status: "signed-in", user } : { status: "signed-out" };
        const target = render({ game, intent, onopen: () => {} });
        expect(target.textContent).toContain("対局の棋譜・結果は公開されます。");
        expect(target.textContent).toContain(legalAcknowledgement);
        expect(
          target.querySelectorAll('nav a[target="_blank"][rel="noopener noreferrer"]').length,
        ).toBeGreaterThan(0);
        expect(Boolean(target.querySelector('input[autocomplete="nickname"]'))).toBe(!user);
        expect(Boolean(target.querySelector('[aria-label="アイコンをランダムに変更"]'))).toBe(
          !user,
        );
        expect(target.textContent!.includes("対局モード")).toBe(
          intent === "create" && gameCatalog[game].hasModes,
        );
        expect(target.textContent!.includes("三人攻撃禁止")).toBe(
          intent === "create" && game === "four-shogi",
        );
        expect(target.textContent!.includes("禁手ルール")).toBe(
          intent === "create" && game === "gomoku",
        );
        expect(target.querySelectorAll('[role="listbox"]')).toHaveLength(
          intent === "create" ? 2 : 0,
        );
      }
    }
  }
});
test("6ゲームごとに設定を絞り、登録者の名前と空のルーム名を省く", async () => {
  session.current = { status: "signed-in", user: account };
  for (const game of gameIds) {
    responses.push(accountResponse());
    respond({ error: "rate_limited" }, 429);
    const result = await submitRoom(
      input({
        game,
        avatarPresetId: undefined,
        mode: "doubles",
        roomName: "",
        editedRoomName: "",
        forbiddenRules: false,
        threePlayerAttackProhibited: false,
      }),
      active,
    );
    expect(result.message).toContain("しばらく");
    expect(events.at(-1)).toMatchObject({ name: "entry_failed", reason: "rate_limited", game });
    expect(requests.at(-1)!.body).toEqual({
      quickPlay: false,
      timeControl: roomTimeControl,
      ...(game !== "four-reversi" ? { game } : {}),
      ...(game.startsWith("four-") ? { mode: "doubles" } : {}),
      ...(game === "four-shogi" ? { threePlayerAttackProhibited: false } : {}),
      ...(game === "gomoku" ? { forbiddenRules: false } : {}),
    });
  }
});
test("確認後に既定のルーム名が変わったら再送を待ち、編集済みの名前は維持する", async () => {
  session.current = { status: "signed-in", user: account };
  responses.push(accountResponse("花子"));
  await submitRoom(
    input({ editedRoomName: null, roomName: "太郎の部屋", avatarPresetId: undefined }),
    active,
  );
  expect(requests).toHaveLength(1);
  responses.push(accountResponse());
  respond({ error: "account_busy" }, 409);
  await submitRoom(input({ avatarPresetId: undefined }), active);
  expect(requests.at(-1)?.body).toMatchObject({ roomName: "練習" });
});
test("一覧参加の部屋番号は読み取り専用で、ログイン確認中・失敗時は参加できない", () => {
  for (const status of ["loading", "error"] as const) {
    session.current = { status };
    const target = render({
      intent: "join",
      selectedRoomId: "12345",
      instanceId,
      unavailable: true,
      onopen: () => {},
    });
    expect(target.textContent).toContain("ルーム 12345 に参加");
    expect(target.querySelector("input")).toBeNull();
    expect(target.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(true);
    expect(target.textContent).toContain(
      status === "loading" ? "ログイン状態を確認しています" : "再試行",
    );
  }
});
test("セッションの遅着と不正な資格では席も名前も保存しない", async () => {
  responses.push(guestResponse());
  const pending = submitRoom(input({ intent: "join" }), active);
  session.current = { status: "signed-in", user: account };
  await pending;
  expect(session.current.user.name).toBe(profile.name);
  expect(requests).toHaveLength(1);
  responses.push(accountResponse());
  respond({ room, membership: { ...membership, role: "player" } }, 201);
  expect((await submitRoom(input({ avatarPresetId: undefined }), active)).path).toBeUndefined();
  expect(sessionStorage.getItem(storageKey)).toBeNull();
  expect(newDraft().name).toBe("");
});
test("復帰時の本人確認が失敗したら、作成を送らず再試行を案内する", async () => {
  session.current = { status: "signed-in", user: account };
  respond({}, 503);
  const focus = loadSession(fetch, true);
  const result = await submitRoom(input({ avatarPresetId: undefined }), active);
  await focus;
  expect(result.message).toBe("通信に失敗しました。もう一度お試しください。");
  expect(requests.map((r) => r.url)).toEqual([sessionUrl]);
});
test("同じゲストに別タブでアイコンが設定された場合は再確認を待つ", async () => {
  session.current = { status: "signed-in", user: { ...guestSession, nameCustomized: false } };
  responses.push(guestResponse({ ...guest, avatarPresetId: avatarPresets[1]!.id }));
  const result = await submitRoom(input(), active);
  expect(result.message).toContain("別の操作");
  expect(requests).toHaveLength(1);
  expect(events.at(-1)).toMatchObject({ reason: "guest_failed" });
});
test("未設定ゲストに名前入力を出し、閉じても保存名は変えず下書きだけを引き継ぐ", async () => {
  session.current = { status: "signed-in", user: { ...guestSession, nameCustomized: false } };
  window.localStorage.setItem("tetraboard:guest-name", "前の名前");
  let draft;
  const target = render({
    onclose: (value) => {
      draft = value;
    },
  });
  const nickname = target.querySelector("input")!;
  expect(nickname.value).toBe("前の名前");
  enter(nickname, "新しい名前");
  enter(target.querySelectorAll("input")[1]!, "");
  flushSync(() => target.querySelector<HTMLButtonElement>('[aria-label="閉じる"]')!.click());
  await tick();
  expect(draft).toMatchObject({ editedRoomName: "", name: "新しい名前" });
  const reopened = render({ initial: draft });
  expect(reopened.querySelectorAll("input")[1]!.value).toBe("");
  expect(newDraft().name).toBe("前の名前");
  expect(events).toHaveLength(2);
});
test("持ち時間と秒読みは一方だけなしにでき、四人将棋の設定を送る", () => {
  let sent: Submission | undefined;
  const target = render({
    game: "four-shogi",
    submit: async (data) => {
      sent = data;
      return {};
    },
  });
  const [main, byoyomi] = target.querySelectorAll('[role="listbox"]');
  // happy-dom は Popover API を実装していません。
  main!.parentElement!.hidePopover = () => {};
  flushSync(() => main!.querySelector("button")!.click());
  expect(byoyomi!.querySelector("button")!.disabled).toBe(true);
  flushSync(() => target.querySelector<HTMLInputElement>('[value="off"]')!.click());
  submit(target);
  expect(sent).toMatchObject({
    threePlayerAttackProhibited: false,
    timeControl: { mainTimeMs: 0, byoyomiMs: 30000 },
  });
});

test("6ゲームの初回ゲストは作成でも参加でもプロフィール確定後にだけ送信する", async () => {
  for (const game of gameIds) {
    for (const intent of ["create", "join"] as const) {
      session.current = { status: "signed-out" };
      requests.length = 0;
      respond({ user: null });
      respond({ user: null });
      respond(guest, 201);
      responses.push(guestResponse());
      respond({ error: "account_busy" }, 409);
      await submitRoom(
        input({ game, intent, editedRoomName: null, roomName: "太郎の部屋" }),
        active,
      );
      expect(requests.map((r) => r.url)).toEqual([
        sessionUrl,
        sessionUrl,
        "/api/account/guest",
        sessionUrl,
        intent === "join" ? joinUrl : createUrl,
      ]);
      expect(requests[2]!.body).toEqual({ name: "太郎", avatarPresetId });
      expect(requests[4]!.body).toMatchObject({ name: "太郎" });
      expect(requests[4]!.init.headers).toEqual(headers);
      expect(newDraft().name).toBe("");
    }
  }
});
test("一覧からの参加は選んだ番号と世代を送り、失敗後も入力を表示する", async () => {
  respond({ providers: ["google", "twitter", "discord"] });
  const target = render({ intent: "join", game: "shogi", selectedRoomId: "12345", instanceId });
  enter(target.querySelector("input")!, "名前");
  respond({ user: null });
  respond({ error: "not_found" }, 404);
  submit(target);
  await new Promise((resolve) => setTimeout(resolve, 0));
  flushSync();
  expect(target.querySelector('[role="alert"]')?.textContent).toContain("ルームが見つかりません。");
  expect(target.querySelector("input")!.value).toBe("名前");
  expect(target.textContent).toContain("Google・X・Discord");
  expect(requests.map((r) => r.url)).toEqual([
    "/api/login-providers",
    sessionUrl,
    "/api/rooms/12345?stamps=1&eliminatedHands=1",
  ]);
  expect(events).toEqual([
    { name: "entry_opened", game: "shogi", intent: "join" },
    { name: "entry_submitted", game: "shogi", intent: "join" },
    { name: "entry_failed", game: "shogi", intent: "join", reason: "not_found" },
  ]);
});

test("送信前にダイアログを開いた本人が変わったら入室を破棄する", () => {
  session.current = { status: "signed-in", user: account };
  const target = render({ intent: "join", selectedRoomId: "12345", instanceId });
  flushSync(() => {
    session.current = { status: "signed-in", user: guestSession };
  });
  submit(target);
  expect(requests).toHaveLength(0);
  expect(events).toHaveLength(1);
});

test("本人・ユーザー名・ゲスト区分・入室セッションの変更後は作成も参加も送らない", async () => {
  for (const intent of ["join", "create"] as const) {
    for (const [previous, next, headers] of [
      [account, { ...profile, profileId: playerId }, { "X-Supporter-Viewer-Ref": "same" }],
      [account, { ...profile, username: "other" }, { "X-Supporter-Viewer-Ref": "same" }],
      [account, { ...profile, isGuest: true }, { "X-Room-Entry-Session-Ref": "same" }],
      [account, profile, { "X-Supporter-Viewer-Ref": "after" }],
      [{ ...guest, entryRef: "before" }, guest, { "X-Room-Entry-Session-Ref": "after" }],
    ] as const) {
      session.current = { status: "signed-in", user: previous };
      requests.length = 0;
      responses.push(Response.json({ user: next }, { headers }));
      const result = await submitRoom(
        input({ intent, instanceId, avatarPresetId: undefined }),
        active,
      );
      expect(result).toEqual({});
      expect(requests.map((r) => r.url)).toEqual([sessionUrl]);
      expect(events.at(-1)).toMatchObject({ name: "entry_submitted" });
      expect(sessionStorage.getItem(storageKey)).toBeNull();
    }
  }
});

test("同じ本人とセッションの再確認後は参加を続ける", async () => {
  session.current = { status: "signed-in", user: guestSession };
  responses.push(guestResponse());
  respond({ room, membership: { ...membership, role: "player" } });
  const result = await submitRoom(input({ intent: "join", avatarPresetId: undefined }), active);
  expect(result.path).toBe("/rooms/12345");
  expect(requests.map((r) => r.url)).toEqual([sessionUrl, joinUrl]);
});

test("別タブで作られたゲストを自分の作成結果として扱わない", async () => {
  responses.push(guestResponse());
  expect(await submitRoom(input(), active)).toEqual({});
  expect(requests.map((r) => r.url)).toEqual([sessionUrl]);
  session.current = { status: "signed-out" };
  requests.length = 0;
  respond({ user: null });
  respond(guest, 200);
  responses.push(guestResponse());
  expect(await submitRoom(input(), active)).toEqual({});
  expect(requests.map((r) => r.url)).toEqual([sessionUrl, "/api/account/guest", sessionUrl]);
});

test("ゲスト作成のエラー文は文字列のときだけ表示する", async () => {
  for (const [message, expected] of [
    ["名前の指定が正しくありません。", "名前の指定が正しくありません。"],
    [42, "通信に失敗しました。もう一度お試しください。"],
  ] as const) {
    respond({ user: null });
    respond({ message }, 400);
    expect((await submitRoom(input(), active)).message).toBe(expected);
  }
});

const joinInput = () => input({ intent: "join", avatarPresetId: undefined });
const joined = () => Response.json({ room, membership: { ...membership, role: "player" } });

test("参加のPOST後に同じセッションで名前が変わっても席を保存し、ルームへ進む", async () => {
  session.current = { status: "signed-in", user: account };
  responses.push(accountResponse());
  const post = deferResponse();
  const entry = submitRoom(joinInput(), active);
  await post.requested;
  expect(requests.map((r) => r.url)).toEqual([sessionUrl, joinUrl]);
  const focus = deferResponse();
  const refresh = loadSession(fetch, true);
  post.resolve(joined());
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(sessionStorage.getItem(storageKey)).toBeNull();
  focus.resolve(accountResponse("花子"));
  await refresh;
  expect((await entry).path).toBe("/rooms/12345");
  expect(session.current.user.name).toBe("花子");
  expect(sessionStorage.getItem(storageKey)).toBe(token);
  expect(events).toHaveLength(2);
  expect(events.at(-1)).toMatchObject({ name: "room_joined" });
});

test("本人が同じでもページを離れた後に届いた参加資格は保存しない", async () => {
  session.current = { status: "signed-in", user: account };
  let visible = true;
  responses.push(accountResponse());
  const post = deferResponse();
  const entry = submitRoom(joinInput(), () => visible);
  await post.requested;
  expect(requests.at(-1)?.url).toBe(joinUrl);
  visible = false;
  post.resolve(joined());
  expect(await entry).toEqual({});
  expect(sessionStorage.getItem(storageKey)).toBeNull();
});

for (const succeeds of [true, false]) {
  for (const latestFirst of [true, false]) {
    test(`本人確認が重なり${latestFirst ? "新しい" : "古い"}確認が先に完了しても、最新の確認が${succeeds ? "成功したら参加する" : "失敗したら止める"}`, async () => {
      session.current = { status: "signed-in", user: account };
      const first = deferResponse();
      const latest = deferResponse();
      responses.push(accountResponse(), joined());
      const a = loadSession(fetch, true);
      const entry = submitRoom(joinInput(), active);
      const b = loadSession(fetch, true);
      const result = succeeds ? accountResponse() : new Response(null, { status: 503 });
      if (latestFirst) {
        latest.resolve(result);
        await b;
        first.reject(new Error("古い要求の通信失敗"));
        await a;
      } else {
        first.resolve(accountResponse());
        await a;
        expect(requests.map((r) => r.url)).toEqual([sessionUrl, sessionUrl]);
        latest.resolve(result);
        await b;
      }
      const outcome = await entry;
      if (succeeds) {
        expect(outcome.path).toBe("/rooms/12345");
        expect(sessionStorage.getItem(storageKey)).toBe(token);
        expect(requests.map((r) => r.url)).toEqual([sessionUrl, sessionUrl, sessionUrl, joinUrl]);
      } else {
        expect(outcome.message).toBe("通信に失敗しました。もう一度お試しください。");
        expect(requests.map((r) => r.url)).toEqual([sessionUrl, sessionUrl]);
        expect(sessionStorage.getItem(storageKey)).toBeNull();
      }
    });
  }
}

test("入室の照会中に同じ本人の名前が更新されたら、新しい名前を保って参加する", async () => {
  session.current = { status: "signed-in", user: account };
  const original = deferResponse();
  const entry = submitRoom(joinInput(), active);
  await original.requested;
  responses.push(accountResponse("花子"), joined());
  await loadSession(fetch, true);
  original.resolve(accountResponse());
  expect((await entry).path).toBe("/rooms/12345");
  expect(session.current.user.name).toBe("花子");
  expect(sessionStorage.getItem(storageKey)).toBe(token);
});

test("参加の応答前に最新の確認が通信に失敗した場合も席を保存しない", async () => {
  session.current = { status: "signed-in", user: account };
  responses.push(accountResponse());
  const post = deferResponse();
  const entry = submitRoom(joinInput(), active);
  await post.requested;
  const first = deferResponse();
  const latest = deferResponse();
  const a = loadSession(fetch, true);
  const b = loadSession(fetch, true);
  first.resolve(accountResponse());
  latest.reject(new Error("通信失敗"));
  await Promise.all([a, b]);
  post.resolve(joined());
  expect((await entry).message).toBe("通信に失敗しました。もう一度お試しください。");
  expect(sessionStorage.getItem(storageKey)).toBeNull();
});

test("入室の古い未ログイン応答で、復帰時に確認した本人を上書きしない", async () => {
  session.current = { status: "signed-in", user: account };
  const old = deferResponse();
  const entry = submitRoom(joinInput(), active);
  await old.requested;
  responses.push(accountResponse("花子"));
  await loadSession(fetch, true);
  old.resolve(Response.json({ user: null }));

  expect(await entry).toEqual({});
  expect(session.current).toMatchObject({
    status: "signed-in",
    user: { name: "花子", profileId: account.profileId, viewerRef: "same" },
  });
  expect(requests.map((r) => r.url)).toEqual([sessionUrl, sessionUrl]);
  expect(events).toEqual([{ name: "entry_submitted", intent: "join", game: "four-reversi" }]);
});

test("ゲスト作成前の古い本人確認で、復帰時に確認した未ログイン状態を上書きしない", async () => {
  const old = deferResponse();
  const entry = submitRoom(input(), active);
  await old.requested;
  respond({ user: null });
  await loadSession(fetch, true);
  old.resolve(accountResponse());

  expect(await entry).toEqual({});
  expect(session.current).toEqual({ status: "signed-out" });
  expect(requests.map((r) => r.url)).toEqual([sessionUrl, sessionUrl]);
  expect(events).toEqual([{ name: "entry_submitted", intent: "create", game: "four-reversi" }]);
});

test("登録者とゲストは入室の参照かプロフィールIDが欠けていたら照会を始めない", async () => {
  for (const user of [
    profile,
    guest,
    { ...account, profileId: undefined },
    { ...guestSession, profileId: undefined },
  ]) {
    session.current = { status: "signed-in", user };

    expect(await submitRoom(joinInput(), active)).toEqual({});
    expect(requests).toHaveLength(0);
    expect(sessionStorage.getItem(storageKey)).toBeNull();
  }
});

test("再確認の応答に本人の参照がなければ作成も参加も送らない", async () => {
  for (const intent of ["create", "join"] as const) {
    for (const [previous, user] of [
      [account, profile],
      [guestSession, guest],
    ] as const) {
      session.current = { status: "signed-in", user: previous };
      requests.length = 0;
      respond({ user });
      expect(await submitRoom(input({ intent, avatarPresetId: undefined }), active)).toEqual({});
      expect(requests.map((r) => r.url)).toEqual([sessionUrl]);
    }
  }
});

test("ゲスト作成後の読み戻しで入室の参照が欠けていたらルームを作成しない", async () => {
  respond({ user: null });
  respond(guest, 201);
  respond({ user: guest });
  expect(await submitRoom(input(), active)).toEqual({});
  expect(requests.map((r) => r.url)).toEqual([sessionUrl, "/api/account/guest", sessionUrl]);
});

test("参加・作成を開いたとき、ニックネームを入力する場合だけ欄にフォーカスする", async () => {
  for (const intent of ["join", "create"] as const) {
    for (const user of [null, { ...guestSession, nameCustomized: false }, account, guestSession]) {
      session.current = user ? { status: "signed-in", user } : { status: "signed-out" };
      const target = render({ intent, onopen: () => {} });
      await tick();
      const nickname = target.querySelector('input[autocomplete="nickname"]');
      if (!user || ("nameCustomized" in user && !user.nameCustomized)) {
        expect(nickname).not.toBeNull();
        expect(document.activeElement).toBe(nickname);
      } else {
        expect(nickname).toBeNull();
        expect(document.activeElement).toBe(
          target.querySelector('dialog[open] .modal__dialog[tabindex="-1"]'),
        );
      }
    }
  }
});
