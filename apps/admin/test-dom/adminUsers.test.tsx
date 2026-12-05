import { expect, test } from "bun:test";
import { MemoryRouter } from "react-router";
import { AdminApp } from "../src/AdminApp";
import { ThemeProvider } from "../src/components/ThemeProvider";
import { Users } from "../src/Users";
import { act, clock, flush, press, render, requests } from "../../web/test-dom/support";

const profileId = "10000000-0000-4000-8000-000000000001";
const guestProfileId = "20000000-0000-4000-8000-000000000002";
const user = {
  name: "表示名",
  username: "guest_0123456789abcd",
  avatarUrl: "/api/avatars/a7e7ab0a-0001-4000-8000-000000000001",
  profileId,
  createdAtMs: Date.parse("2026-12-02T14:59:00Z"),
  lastLoginAtMs: Date.parse("2026-12-02T15:00:00Z"),
};
const firstPage = { users: [user], nextCursor: "linked:1796223540000:21" };
const lastPage = {
  users: [{ ...user, name: null, username: null, profileId: null, lastLoginAtMs: null }],
  nextCursor: null,
};
const emptyPage = { users: [], nextCursor: null };
const button = (view: HTMLElement, label: string) =>
  [...view.querySelectorAll("button")].find((candidate) => candidate.textContent === label)!;
const tab = (view: HTMLElement, label: string) =>
  [...view.querySelectorAll<HTMLElement>('[role="tab"]')].find(
    (candidate) => candidate.textContent === label,
  )!;
const selectTab = (view: HTMLElement, label: string) => act(() => tab(view, label).click());
const userRequests = () => requests.filter(({ url }) => url.startsWith("/api/admin/users?"));

test("JSTの日時、保存済みの表示用ID、UUIDリンクを表示し、前後のページを再取得する", async () => {
  const view = render(<Users />);
  expect(view.textContent).toContain("読み込んでいます");
  expect(tab(view, "連携済み").getAttribute("aria-selected")).toBe("true");
  const [linked] = userRequests();
  expect(linked?.url).toBe("/api/admin/users?status=linked");
  linked!.respond(firstPage);
  await flush();

  const [row] = view.querySelectorAll("tbody tr");
  expect(row?.textContent).toContain("表示名");
  expect(row?.textContent).toContain("@guest_0123456789abcd");
  expect([...row!.querySelectorAll("time")].map((time) => time.textContent)).toEqual([
    "2026/12/02 23:59",
    "2026/12/03 00:00",
  ]);
  expect(view.querySelector("thead")?.textContent).toContain("最終ログイン日（日本時間）");
  const profile = row!.querySelector("a")!;
  expect(profile.getAttribute("href")).toBe(`/players/${profileId}`);
  expect(profile.getAttribute("target")).toBeNull();
  expect(button(view, "前へ").getAttribute("aria-disabled")).toBe("true");

  press(view, "次へ");
  expect(view.textContent).not.toContain("表示名");
  expect(new URL(userRequests()[1]!.url, location.origin).searchParams.get("cursor")).toBe(
    firstPage.nextCursor,
  );
  userRequests()[1]!.respond(lastPage);
  await flush();
  const cells = [...view.querySelectorAll("tbody td")].map((cell) => cell.textContent);
  expect(cells).toEqual([
    "未設定",
    "未設定",
    "2026/12/02 23:59",
    "記録なし",
    "公開プロフィールなし",
  ]);
  expect(view.querySelector("tbody a")).toBeNull();
  expect(button(view, "次へ").getAttribute("aria-disabled")).toBe("true");

  press(view, "前へ");
  expect(userRequests()[2]!.url).toBe("/api/admin/users?status=linked");
  userRequests()[2]!.respond(firstPage);
  await flush();
  expect(view.textContent).toContain("表示名");
  expect(button(view, "前へ").getAttribute("aria-disabled")).toBe("true");
});

test("ページ操作中もフォーカスを保ち、読み込み中とページの端では再取得しない", async () => {
  const view = render(<Users />);
  userRequests()[0]!.respond(firstPage);
  await flush();
  const next = button(view, "次へ");
  const previous = button(view, "前へ");
  act(() => next.focus());
  press(view, "次へ");
  expect(document.activeElement).toBe(next);
  expect(next.disabled).toBe(false);
  expect(next.getAttribute("aria-disabled")).toBe("true");
  expect(previous.getAttribute("aria-disabled")).toBe("true");
  press(view, "次へ");
  press(view, "前へ");
  expect(userRequests()).toHaveLength(2);

  userRequests()[1]!.respond(lastPage);
  await flush();
  expect(document.activeElement).toBe(next);
  expect(next.getAttribute("aria-disabled")).toBe("true");
  press(view, "次へ");
  expect(userRequests()).toHaveLength(2);

  act(() => previous.focus());
  press(view, "前へ");
  expect(document.activeElement).toBe(previous);
  expect(previous.disabled).toBe(false);
  expect(previous.getAttribute("aria-disabled")).toBe("true");
  press(view, "前へ");
  expect(userRequests()).toHaveLength(3);

  userRequests()[2]!.respond(firstPage);
  await flush();
  expect(document.activeElement).toBe(previous);
  expect(previous.getAttribute("aria-disabled")).toBe("true");
  press(view, "前へ");
  expect(userRequests()).toHaveLength(3);
});

test("タブは先頭に戻り、旧ページの応答を破棄し、空と取得失敗を区別する", async () => {
  const view = render(<Users />);
  userRequests()[0]!.respond(firstPage);
  await flush();
  press(view, "次へ");
  const pending = userRequests()[1]!;
  selectTab(view, "未連携");
  expect(pending.init.signal?.aborted).toBe(true);
  expect(userRequests()[2]!.url).toBe("/api/admin/users?status=unlinked");
  pending.respond({ users: [{ ...user, name: "遅れて届いた利用者" }], nextCursor: null });
  userRequests()[2]!.respond({ message: "一覧の取得に失敗しました。" }, 503);
  await flush();
  expect(view.textContent).not.toContain("遅れて届いた利用者");
  expect(view.querySelector('[role="alert"]')?.textContent).toBe("一覧の取得に失敗しました。");
  press(view, "再試行");
  userRequests()[3]!.respond(emptyPage);
  await flush();
  expect(view.textContent).toContain("表示するユーザーはいません");
  expect(view.querySelector('[role="alert"]')).toBeNull();
  expect(button(view, "前へ").getAttribute("aria-disabled")).toBe("true");
  expect(button(view, "次へ").getAttribute("aria-disabled")).toBe("true");

  selectTab(view, "連携済み");
  expect(userRequests()[4]!.url).toBe("/api/admin/users?status=linked");
  expect(view.textContent).toContain("1 ページ目");
});

for (const status of [401, 403])
  test(`有効な一覧リクエストが${status}なら共通のセッション確認画面に戻る`, async () => {
    const view = render(
      <ThemeProvider>
        <MemoryRouter basename="/admin" initialEntries={["/admin/users"]}>
          <AdminApp />
        </MemoryRouter>
      </ThemeProvider>,
    );
    expect(userRequests()).toHaveLength(0);
    await act(async () => {
      requests[0]!.respond({ name: "管理者", username: null });
      await import("../src/Users");
    });
    clock.advance(500);
    await flush();
    userRequests()[0]!.respond(firstPage);
    await flush();
    expect(view.textContent).toContain("表示名");
    press(view, "次へ");
    const obsolete = userRequests()[1]!;
    selectTab(view, "未連携");
    obsolete.respond({ message: "破棄済みのエラー" }, 403);
    userRequests()[2]!.respond({
      users: [{ ...user, name: "未連携の利用者", profileId: guestProfileId }],
      nextCursor: null,
    });
    await flush();
    expect(view.querySelector("tbody a")?.getAttribute("href")).toBe(`/players/${guestProfileId}`);
    selectTab(view, "連携済み");
    userRequests()[3]!.respond({ message: "管理画面を利用できません。" }, status);
    await flush();
    expect(view.textContent).not.toContain("未連携の利用者");
    expect(view.querySelector("table")).toBeNull();
    expect(view.querySelector('nav[aria-label="管理画面"]')).toBeNull();
    expect(view.querySelector('[role="alert"]')?.textContent).toBe("管理画面を利用できません。");
  });

test("金色の枠の更新後は最新の利用者とカーソルでページを進み、全行が消えた場合は空を表示する", async () => {
  const view = render(<Users />);
  const gold = { ...user, avatarFrame: "gold" };
  userRequests()[0]!.respond({ ...firstPage, users: [gold] });
  await flush();
  expect(view.querySelector('[data-avatar-frame="gold"]')).not.toBeNull();
  clock.advance(45_000);
  const nextCursor = "linked:1796223540000:15";
  const currentUser = { ...user, name: "新しい先頭行" };
  userRequests()[1]!.respond({ users: [currentUser], nextCursor });
  await flush();
  expect(view.textContent).not.toContain(user.name);
  expect(view.textContent).toContain(currentUser.name);
  expect(view.querySelector('[data-avatar-frame="gold"]')).toBeNull();
  press(view, "次へ");
  expect(new URL(userRequests()[2]!.url, location.origin).searchParams.get("cursor")).toBe(
    nextCursor,
  );
  userRequests()[2]!.respond(lastPage);
  await flush();
  expect(view.querySelectorAll("tbody tr")).toHaveLength(1);
  clock.advance(45_000);
  userRequests()[3]!.respond(emptyPage);
  await flush();
  expect(view.textContent).toContain("このページに表示するユーザーはいません");
  expect(view.querySelector("tbody tr")).toBeNull();
  expect(button(view, "次へ").getAttribute("aria-disabled")).toBe("true");
});
