import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import type { SupporterManagement, SupporterOffer } from "@tetraboard/protocol";
import { MemoryRouter, Route, Routes, useLocation, useNavigationType } from "react-router";
import { AccountContext } from "../src/features/account/useAccount";
import { AccountLayout } from "../src/features/account/AccountSession";
import { ProfilePage } from "../src/features/account/AccountPages";
import { advanceAccountRequestGeneration } from "../src/features/account/accountRequestScope";
import { saveRegistrationReturn } from "../src/features/account/registrationReturn";
import { saveSupporterCheckoutReturn } from "../src/features/account/supporterCheckoutReturn";
import { SupporterManagementPage } from "../src/features/account/SupporterManagementPage";
import { profile } from "../test/fixtures/account";
import {
  focusAfterSessionInterval,
  act,
  clock,
  flush,
  press,
  render,
  requests,
  rerender,
} from "./harness";

const path = "/api/account/supporter/cancel";
const viewerRef = "abcdefghijklmnopqrstuv";
const otherViewerRef = "ABCDEFGHIJKLMNOPQRSTUV";
const pendingDate = "2026-12-03T08:00:00Z";
const ready = {
  viewerRef,
  state: "ready",
  paidThrough: "2026-12-31T23:00:00Z",
  nextRenewalAt: "2027-01-31T23:00:00Z",
  acceptedAt: null,
  stripeConfirmedAt: null,
  membership: { active: true, until: "2027-01-01T23:00:00Z" },
  cardUpdateAvailable: false,
  confirmationToken: "confirmation-a",
} satisfies SupporterManagement;
const pending = {
  ...ready,
  state: "pending",
  nextRenewalAt: undefined,
  acceptedAt: pendingDate,
  confirmationToken: "retry-a",
} satisfies SupporterManagement;

const posts = () =>
  requests.filter((request) => request.url === path && request.init.method === "POST");
const reads = () =>
  requests.filter((request) => request.url === path && request.init.method !== "POST");
const firstUser = { ...profile, profileId: "10000000-0000-4000-8000-000000000001" };
const nextUser = {
  ...profile,
  name: "別の本人",
  username: "other_account",
  profileId: "10000000-0000-4000-8000-000000000002",
};

function page(user = firstUser, generation = 1) {
  return (
    <MemoryRouter>
      <AccountContext.Provider
        value={{
          user,
          loading: false,
          error: null,
          identityGeneration: generation,
          sessionViewerRef: viewerRef,
          isConfirmedSession: () => true,
          refresh: async () => {},
          update: () => {},
        }}
      >
        <SupporterManagementPage />
      </AccountContext.Provider>
    </MemoryRouter>
  );
}

test("確認を開くまで送信せず、通信失敗では成功表示をせず受付状態を読み直せる", async () => {
  const view = render(page());
  reads()[0]!.respond(ready);
  await flush();
  expect(view.textContent).toContain("支払い済み期限");
  expect(view.textContent).toContain("次の更新日時 2027年2月1日 8:00:00（日本時間）");
  expect(view.textContent).toContain("日割り返金はありません");
  expect(posts()).toHaveLength(0);
  press(view, "解約内容を確認");
  expect(view.textContent).toContain(
    "TetraBoard プレミアムサポーターの契約の期間末解約を申し込みます。",
  );
  expect(view.textContent).toContain("次の更新日時より前にサイトで解約を受け付けた場合");
  expect(posts()).toHaveLength(0);
  press(view, "解約を申し込む");
  expect(JSON.parse(String(posts()[0]!.init.body))).toEqual({
    confirmationToken: "confirmation-a",
  });
  posts()[0]!.reject(new TypeError("offline"));
  await flush();
  expect(view.textContent).toContain("受付結果を確認できません");
  expect(view.textContent).not.toContain("解約予約を確認しました");
  press(view, "状態を確認");
  reads()[1]!.respond(pending);
  await flush();
  expect(view.textContent).toContain("解約の状態を確認中");
  expect(view.textContent).toContain("サイト受付");
});

test("本人切替で古い確認・遅着応答を破棄する", async () => {
  const view = render(page());
  reads()[0]!.respond(ready);
  await flush();
  press(view, "解約内容を確認");
  press(view, "解約を申し込む");
  const old = posts()[0]!;
  advanceAccountRequestGeneration();
  rerender(view, page(nextUser, 2));
  reads()[1]!.respond({ ...ready, state: "none", confirmationToken: undefined });
  old.respond({
    ...ready,
    state: "scheduled",
    acceptedAt: pendingDate,
    stripeConfirmedAt: pendingDate,
  });
  await flush();
  expect(view.textContent).toContain("管理できる契約はありません");
  expect(view.textContent).not.toContain("解約予約を確認しました");
  expect(posts()).toHaveLength(1);
});

const offerPath = "/api/account/supporter/offer";
const membershipPath = "/api/account/supporter";
const storageKey = "tetraboard:supporter-checkout";
const inactive = { active: false, until: null, cancelAtPeriodEnd: false, viewerRef };
const active = { active: true, until: "2027-01-01T23:02:00Z", cancelAtPeriodEnd: true, viewerRef };
const managementTitle = "TetraBoard プレミアムサポーターの契約管理";
const introLinkSelector = 'a[href="/supporter"][aria-label="TetraBoard Premiumの案内を見る"]';
const heading = "TetraBoard プレミアムサポーターの申込状況";
const waiting = "サポーターの資格をまだ確認できていません。";
const offers = () => requests.filter(({ url }) => url === offerPath);
const memberships = () => requests.filter(({ url }) => url === membershipPath);
const sessionReads = () => requests.filter(({ url }) => url === "/api/account/session");
function respondSession(index: number, user: typeof firstUser | null, ref = viewerRef) {
  sessionReads()[index]!.respond({ user }, 200, user ? { "X-Supporter-Viewer-Ref": ref } : {});
}

let navigation: ReturnType<typeof mockNavigation>;
function mockNavigation() {
  return spyOn(performance, "getEntriesByType").mockReturnValue([
    { type: "navigate" } as PerformanceNavigationTiming,
  ]);
}
beforeEach(() => {
  navigation = mockNavigation();
});
afterEach(() => navigation.mockRestore());

function saveReturn(profileId = firstUser.profileId) {
  saveSupporterCheckoutReturn(profileId, viewerRef);
}

function NavigationProbe() {
  const location = useLocation();
  const operation = useNavigationType();
  return (
    <output data-operation={operation}>
      {location.pathname}
      {location.search}
    </output>
  );
}

function profilePage(
  entry: string,
  user: typeof firstUser | null = firstUser,
  generation = 1,
  loading = false,
  error: string | null = null,
  confirmed = true,
) {
  return (
    <MemoryRouter initialEntries={[entry]}>
      <AccountContext.Provider
        value={{
          user,
          loading,
          error,
          sessionViewerRef: user && !user.isGuest ? viewerRef : undefined,
          isConfirmedSession: () => confirmed && !loading && !error,
          identityGeneration: generation,
          refresh: async () => {},
          update: () => {},
        }}
      >
        <Routes>
          <Route path="/account" element={<ProfilePage />} />
          <Route path="/supporter" element={<p>特典紹介</p>} />
          <Route path="/login" element={<p>ログイン先</p>} />
        </Routes>
        <NavigationProbe />
      </AccountContext.Provider>
    </MemoryRouter>
  );
}

function renderCheckoutReturn(entry = "/account?supporter=return") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route element={<AccountLayout />}>
          <Route path="/account" element={<ProfilePage />} />
          <Route path="/account/supporter" element={<SupporterManagementPage />} />
          <Route path="/login" element={<p>ログイン先</p>} />
        </Route>
      </Routes>
      <NavigationProbe />
    </MemoryRouter>,
  );
}

function respondOffer(
  action: SupporterOffer["action"],
  managementAvailable?: boolean,
  index = 0,
  ref: string | undefined = viewerRef,
) {
  offers()[index]!.respond({
    action,
    managementAvailable,
    viewerRef: action === "link" ? undefined : ref,
  });
}

test.each(["return", "cancel"])(
  "%s のクエリを置換で消し、同じセッションの資格のみ表示する",
  async (kind) => {
    saveReturn();
    const view = render(profilePage(`/account?supporter=${kind}&keep=1`, firstUser, 1, true));
    await flush();
    expect(view.querySelector("output")?.textContent).toBe("/account?keep=1");
    expect(view.querySelector("output")?.dataset.operation).toBe("REPLACE");
    expect(sessionStorage.getItem(storageKey)).not.toBeNull();
    expect(memberships()).toHaveLength(0);
    rerender(view, profilePage(`/account?supporter=${kind}&keep=1`));
    await flush();
    expect(sessionStorage.getItem(storageKey)).toBeNull();
    expect(view.textContent).not.toContain(heading);
    memberships()[0]!.respond(active);
    respondOffer("manage");
    await flush();
    expect(view.textContent).toContain(heading);
    expect(view.textContent).toContain(
      "サポーターの資格が有効です（日本時間の2027年1月2日 8:02まで）。",
    );
    expect(view.textContent).not.toMatch(/成功しました|失敗しました|中止しました/);
    expect(view.querySelector('a[href="/account/supporter"]')?.textContent).toBe(
      `${managementTitle}へ`,
    );
    expect(offers()).toHaveLength(1);
    expect(memberships()).toHaveLength(1);
    expect(sessionReads()).toHaveLength(0);
  },
);

test.each(["別の本人", "記録なし", "期限切れ", "壊れた記録", "未ログイン", "ゲスト"])(
  "%s では復帰カードを出さない",
  async (condition) => {
    if (condition !== "記録なし")
      saveReturn(condition === "別の本人" ? nextUser.profileId : firstUser.profileId);
    if (condition === "期限切れ") clock.advance(70 * 60 * 1000);
    if (condition === "壊れた記録") sessionStorage.setItem(storageKey, "{");
    const user =
      condition === "未ログイン"
        ? null
        : condition === "ゲスト"
          ? { ...firstUser, isGuest: true }
          : firstUser;
    const view = render(profilePage("/account?supporter=return", user));
    await flush();
    expect(sessionStorage.getItem(storageKey)).toBeNull();
    expect(memberships()).toHaveLength(0);
    expect(view.textContent).not.toContain(heading);
    if (!user) {
      expect(view.querySelector("output")?.textContent).toBe("/login");
    } else {
      respondOffer(user.isGuest ? "link" : "confirm");
      await flush();
      expect(view.querySelector(introLinkSelector)).not.toBeNull();
      expect(offers()).toHaveLength(1);
    }
  },
);

test.each(["back_forward", "reload", undefined])(
  "読み込み種別が %s の復帰 URL は照合しない",
  async (type) => {
    navigation.mockReturnValue(type ? [{ type } as PerformanceNavigationTiming] : []);
    saveReturn();
    const view = render(profilePage("/account?supporter=return"));
    await flush();
    expect(view.querySelector("output")?.textContent).toBe("/account");
    expect(sessionStorage.getItem(storageKey)).toBeNull();
    expect(memberships()).toHaveLength(0);
    expect(view.textContent).not.toContain(heading);
    respondOffer("confirm");
    await flush();
    expect(view.querySelector(introLinkSelector)).not.toBeNull();
  },
);

test("本人を確認できないときも復帰記録を消費する", async () => {
  saveReturn();
  const view = render(
    profilePage("/account?supporter=return", firstUser, 1, false, "確認できませんでした。"),
  );
  await flush();
  expect(view.querySelector("output")?.textContent).toBe("/account");
  expect(view.textContent).not.toContain(heading);
  expect(sessionStorage.getItem(storageKey)).toBeNull();
  expect(memberships()).toHaveLength(0);
});

test.each([otherViewerRef, undefined])(
  "同じ本人でも別セッションや旧形式 (%s) の資格で復帰カードを表示しない",
  async (ref) => {
    saveReturn();
    const view = renderCheckoutReturn();
    respondSession(0, firstUser);
    await flush();
    memberships()[0]!.respond({ ...active, viewerRef: ref });
    await flush();
    expect(offers()[0]!.init.signal?.aborted).toBe(true);
    respondOffer("resume");
    expect(offers()).toHaveLength(1);
    respondSession(1, firstUser, otherViewerRef);
    await flush();
    respondOffer("confirm", undefined, 1, otherViewerRef);
    await flush();
    expect(view.textContent).not.toContain(heading);
    expect(view.textContent).not.toContain("申込みの画面へ");
    expect(view.querySelector(introLinkSelector)).not.toBeNull();
    expect(view.querySelector("output")?.textContent).toBe("/account");
    expect(sessionStorage.getItem(storageKey)).toBeNull();
  },
);

test.each([
  ["resume", "申込みを再開できます。"],
  ["confirm", "申込みの画面から申し込めます。"],
] as const)("取消から戻ると %s を直ちに表示する", async (action, guidance) => {
  saveReturn();
  const view = render(profilePage("/account?supporter=cancel"));
  await flush();
  respondOffer(action);
  memberships()[0]!.respond(inactive);
  await flush();
  expect(view.textContent).toContain(guidance);
  expect(view.textContent).toContain("申込みの画面へ");
  expect(view.textContent).not.toContain(waiting);
  clock.advance(65_000);
  expect(memberships()).toHaveLength(1);
  expect(offers()).toHaveLength(1);
});

test("受付が closed でも照合した資格が有効なら期限と契約管理を表示する", async () => {
  saveReturn();
  const view = render(profilePage("/account?supporter=cancel"));
  await flush();
  respondOffer("closed");
  memberships()[0]!.respond(active);
  await flush();
  expect(view.textContent).toContain(heading);
  expect(view.textContent).toContain(
    "サポーターの資格が有効です（日本時間の2027年1月2日 8:02まで）。",
  );
  expect(view.querySelector('a[href="/account/supporter"]')?.textContent).toBe(
    `${managementTitle}へ`,
  );
  clock.advance(65_000);
  expect(memberships()).toHaveLength(1);
  expect(offers()).toHaveLength(1);
});

test("復帰直後の再開リンクを保ち、5・10・20・30秒後に資格を読み、手動でも同じ規則を使う", async () => {
  saveReturn();
  const view = render(profilePage("/account?supporter=return"));
  await flush();
  respondOffer("resume");
  for (const [index, wait] of [5_000, 10_000, 20_000, 30_000].entries()) {
    memberships()[index]!.respond(inactive);
    await flush();
    expect(view.textContent).toContain(waiting);
    expect(view.textContent).toContain("申込みの画面へ");
    expect(offers()).toHaveLength(1);
    clock.advance(wait - 1);
    expect(memberships()).toHaveLength(index + 1);
    clock.advance(1);
    await flush();
    expect(memberships()).toHaveLength(index + 2);
  }
  memberships()[4]!.respond(inactive);
  await flush();
  respondOffer("resume", undefined, 1);
  await flush();
  expect(view.textContent).toContain("まだ確認できていません。");
  press(view, "状態を確認");
  expect(memberships()).toHaveLength(6);
  expect(offers()).toHaveLength(3);
  memberships()[5]!.respond(inactive);
  respondOffer("manage", true, 2);
  await flush();
  expect(view.textContent).toContain(waiting);
  clock.advance(5_000);
  await flush();
  memberships()[6]!.respond(active);
  await flush();
  expect(view.textContent).toContain("サポーターの資格が有効です");
  expect(offers()).toHaveLength(4);
  respondOffer("manage", true, 3);
  await flush();
  clock.advance(65_000);
  expect(memberships()).toHaveLength(7);
});

test.each(["closed", "別のセッション"])(
  "最後の offer が %s なら待機を終えてカードを消す",
  async (last) => {
    saveReturn();
    const view = render(profilePage("/account?supporter=return"));
    await flush();
    respondOffer("pending");
    for (const [index, wait] of [5_000, 10_000, 20_000, 30_000, 0].entries()) {
      memberships()[index]!.respond(inactive);
      await flush();
      clock.advance(wait);
      await flush();
    }
    respondOffer(
      last === "closed" ? "closed" : "resume",
      undefined,
      1,
      last === "closed" ? viewerRef : otherViewerRef,
    );
    await flush();
    expect(view.textContent).not.toContain(heading);
    expect(view.textContent).not.toContain("申込みの画面へ");
    expect(view.querySelector("output")?.textContent).toBe("/account");
    expect(offers()).toHaveLength(2);
  },
);

test.each([nextUser, null])(
  "最初の本人確認の直後に別タブで本人が変わった場合は、再確認が終わるまで導線を出さない %j",
  async (currentUser) => {
    saveReturn();
    const view = renderCheckoutReturn();
    respondSession(0, firstUser);
    await flush();
    respondOffer("pending");
    memberships()[0]!.respond(inactive);
    await flush();
    clock.advance(5_000);
    await flush();
    memberships()[1]!.respond({ ...active, viewerRef: otherViewerRef });
    await flush();
    expect(view.textContent).not.toContain(heading);
    expect(view.textContent).not.toContain("サポーターの資格が有効です");
    expect(view.textContent).not.toContain(managementTitle);
    expect(offers()).toHaveLength(1);
    respondSession(1, currentUser, otherViewerRef);
    await flush();
    if (currentUser) {
      respondOffer("closed", undefined, 1, otherViewerRef);
      await flush();
      expect(view.querySelector("output")?.textContent).toBe("/account");
    } else {
      expect(view.querySelector("output")?.textContent).toBe("/login");
      expect(offers()).toHaveLength(1);
    }
    expect(view.textContent).not.toContain(managementTitle);
    clock.advance(65_000);
    expect(memberships()).toHaveLength(2);
  },
);

test("同じ本人の再確認後、通常の導線を新しいセッションに結び付ける", async () => {
  saveReturn();
  const view = renderCheckoutReturn();
  respondSession(0, firstUser);
  await flush();
  respondOffer("pending");
  memberships()[0]!.respond({ ...active, viewerRef: otherViewerRef });
  await flush();
  expect(offers()).toHaveLength(1);
  respondSession(1, firstUser, otherViewerRef);
  await flush();
  respondOffer("manage", true, 1, otherViewerRef);
  await flush();
  memberships()[1]!.respond({ ...active, viewerRef: otherViewerRef });
  await flush();
  expect(view.textContent).toContain(managementTitle);
  expect(view.textContent).toContain("サポーター（日本時間");
  expect(view.textContent).not.toContain(heading);
});

test("資格の照会が途中で一度だけ 503 でも待機を保ち、次に資格が有効なら表示する", async () => {
  saveReturn();
  const view = render(profilePage("/account?supporter=return"));
  await flush();
  respondOffer("pending");
  memberships()[0]!.respond(inactive);
  await flush();
  clock.advance(5_000);
  await flush();
  memberships()[1]!.respond({}, 503);
  await flush();
  expect(view.textContent).toContain(waiting);
  clock.advance(10_000);
  await flush();
  memberships()[2]!.respond(active);
  await flush();
  respondOffer("manage", undefined, 1);
  await flush();
  expect(view.textContent).toContain("サポーターの資格が有効です");
});

test("資格の全回の取得に失敗したら手動で状態を確認できる", async () => {
  saveReturn();
  const view = render(profilePage("/account?supporter=return"));
  await flush();
  respondOffer("pending");
  for (const [index, wait] of [5_000, 10_000, 20_000, 30_000, 0].entries()) {
    memberships()[index]!.reject(new TypeError("offline"));
    await flush();
    clock.advance(wait);
    await flush();
  }
  respondOffer("pending", undefined, 1);
  await flush();
  expect(view.textContent).toContain("まだ確認できていません。");
  press(view, "状態を確認");
  expect(memberships()).toHaveLength(6);
});

function restoreFromBfcache() {
  act(() => window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true })));
}

test.each([false, true])(
  "bfcache 復元で別の本人を確認するまで旧画面の取得と描画を止める (focus が先: %s)",
  async (focusFirst) => {
    saveReturn();
    const view = renderCheckoutReturn();
    respondSession(0, firstUser);
    await flush();
    expect(view.querySelector("h1")?.textContent).toBe(firstUser.name);
    expect(memberships()).toHaveLength(1);
    if (focusFirst) focusAfterSessionInterval();
    restoreFromBfcache();
    await flush();
    const latestSession = focusFirst ? 2 : 1;
    expect(sessionReads()).toHaveLength(latestSession + 1);
    if (focusFirst) {
      expect(sessionReads()[1]!.init.signal?.aborted).toBe(true);
      respondSession(1, firstUser);
      await flush();
    }
    expect(offers()).toHaveLength(1);
    expect(memberships()).toHaveLength(1);
    expect(offers()[0]!.init.signal?.aborted).toBe(true);
    expect(memberships()[0]!.init.signal?.aborted).toBe(true);
    expect(view.textContent).not.toContain(heading);
    expect(view.textContent).not.toContain(managementTitle);

    respondSession(latestSession, nextUser, otherViewerRef);
    await flush();
    expect(view.querySelector("h1")?.textContent).toBe(nextUser.name);
    respondOffer("manage", undefined, 1, otherViewerRef);
    await flush();
    memberships()[1]!.respond({
      ...active,
      until: "2027-02-01T23:02:00Z",
      viewerRef: otherViewerRef,
    });
    await flush();
    expect(view.textContent).toContain("サポーター（日本時間の2027年2月2日まで）");
    expect(view.textContent).toContain(managementTitle);
    expect(view.textContent).not.toContain(heading);

    respondOffer("pending");
    memberships()[0]!.respond(active);
    await flush();
    expect(view.textContent).not.toContain("2027年1月2日");
    expect(view.textContent).not.toContain("申込を確認しています");
    expect(view.textContent).toContain("サポーター（日本時間の2027年2月2日まで）");
  },
);

test.each(["別のセッション", "ログアウト", "一時的な失敗"])(
  "資格表示中の bfcache 復元では旧資格を隠す: %s",
  async (outcome) => {
    saveReturn();
    const view = renderCheckoutReturn();
    respondSession(0, firstUser);
    await flush();
    respondOffer("manage");
    memberships()[0]!.respond(active);
    await flush();
    expect(view.textContent).toContain(heading);
    expect(view.textContent).toContain("サポーター（日本時間の2027年1月2日まで）");

    restoreFromBfcache();
    await flush();
    expect(view.textContent).not.toContain(heading);
    expect(view.textContent).not.toContain("2027年1月2日");
    expect(view.textContent).not.toContain(managementTitle);
    expect(offers()).toHaveLength(1);
    expect(memberships()).toHaveLength(1);
    expect(sessionReads()).toHaveLength(2);
    if (outcome === "ログアウト") {
      respondSession(1, null);
      await flush();
      expect(view.querySelector("output")?.textContent).toBe("/login");
      expect(offers()).toHaveLength(1);
      return;
    }
    if (outcome === "一時的な失敗") {
      sessionReads()[1]!.respond({}, 503);
      await flush();
      expect(view.querySelector('[role="alert"]')?.textContent).toContain(
        "ログイン状態を確認できません",
      );
      expect(view.textContent).not.toContain(managementTitle);
      expect(offers()).toHaveLength(1);
      press(view, "再試行");
      respondSession(2, firstUser, otherViewerRef);
    } else {
      respondSession(1, firstUser, otherViewerRef);
    }
    await flush();
    respondOffer("manage", undefined, 1, otherViewerRef);
    await flush();
    expect(view.textContent).not.toContain(managementTitle);
    memberships()[1]!.respond({
      ...active,
      until: "2027-02-01T23:02:00Z",
      viewerRef: otherViewerRef,
    });
    await flush();
    expect(view.textContent).toContain("サポーター（日本時間の2027年2月2日まで）");
    expect(view.textContent).not.toContain(heading);
    expect(view.textContent).not.toContain("2027年1月2日");
  },
);

test("未確認の本人には通常の導線を取得しない", async () => {
  const view = render(profilePage("/account", firstUser, 1, false, null, false));
  await flush();
  expect(offers()).toHaveLength(0);
  expect(view.textContent).not.toContain(managementTitle);
});

test("本人を切り替えると以前の資格照会とタイマーを止め、遅着した応答を表示しない", async () => {
  saveReturn();
  const view = render(profilePage("/account?supporter=return"));
  await flush();
  respondOffer("pending");
  memberships()[0]!.respond(inactive);
  await flush();
  clock.advance(5_000);
  await flush();
  advanceAccountRequestGeneration();
  rerender(view, profilePage("/account", nextUser, 2));
  expect(memberships()[1]!.init.signal?.aborted).toBe(true);
  memberships()[1]!.respond(active);
  respondOffer("closed", undefined, 1, otherViewerRef);
  await flush();
  clock.advance(65_000);
  expect(memberships()).toHaveLength(2);
  expect(view.textContent).not.toContain(heading);
  expect(view.textContent).not.toContain("サポーターの資格が有効です");
  expect(view.querySelector("output")?.textContent).toBe("/account");
});

test("Stripe から戻る場合は登録の復帰先へ移動しない", async () => {
  saveRegistrationReturn({ path: "/games/four-shogi" }, true);
  saveReturn();
  const view = render(
    <MemoryRouter initialEntries={["/account?supporter=return"]}>
      <Routes>
        <Route element={<AccountLayout />}>
          <Route path="/account" element={<ProfilePage />} />
          <Route path="/games/four-shogi" element={<p>登録の復帰先</p>} />
        </Route>
      </Routes>
      <NavigationProbe />
    </MemoryRouter>,
  );
  await flush();
  respondSession(0, firstUser);
  await flush();
  respondOffer("pending");
  memberships()[0]!.respond(inactive);
  await flush();
  expect(view.querySelector("output")?.textContent).toBe("/account");
  expect(view.querySelector("output")?.dataset.operation).toBe("REPLACE");
  expect(view.textContent).not.toContain("登録の復帰先");
  expect(view.textContent).toContain(heading);
});

test("フォーカス復帰の同一本人の確認では古い照会を破棄し、同じセッションで資格を確認する", async () => {
  saveReturn();
  const view = render(
    <MemoryRouter initialEntries={["/account?supporter=return"]}>
      <Routes>
        <Route element={<AccountLayout />}>
          <Route path="/account" element={<ProfilePage />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
  respondSession(0, firstUser);
  await flush();
  focusAfterSessionInterval();
  respondSession(1, firstUser);
  await flush();
  expect(memberships()[0]!.init.signal?.aborted).toBe(true);
  memberships()[0]!.respond({ ...active, viewerRef: otherViewerRef });
  respondOffer("resume", undefined, 0, otherViewerRef);
  memberships()[1]!.respond(active);
  respondOffer("manage", undefined, 1);
  await flush();
  expect(view.textContent).toContain(heading);
  expect(view.textContent).toContain("サポーターの資格が有効です");
  expect(sessionReads()).toHaveLength(2);
});

test.each([
  ["link", true, null],
  ["finish_registration", true, null],
  ["confirm", true, null],
  ["resume", true, null],
  ["pending", true, "申込を確認しています"],
  ["review", false, "運営の確認待ちです"],
  ["manage", false, managementTitle],
  ["closed", false, null],
] as const)("マイページの %s の導線は offer 1回で出す", async (action, showsIntro, notice) => {
  const user = action === "link" ? { ...firstUser, isGuest: true } : firstUser;
  const view = render(profilePage("/account", user));
  expect(view.querySelector('a[href="/supporter"]')).toBeNull();
  respondOffer(action);
  await flush();
  expect(offers()).toHaveLength(1);
  if (action === "manage") {
    expect(view.textContent).not.toContain(managementTitle);
    memberships()[0]!.respond(active);
    await flush();
    expect(view.textContent).toContain("サポーター（日本時間の2027年1月2日まで）");
    expect(view.textContent).toContain("期間末で解約予定");
  } else {
    expect(memberships()).toHaveLength(0);
  }
  if (notice) expect(view.textContent).toContain(notice);
  expect(view.querySelector('a[href="/account/supporter"]')?.textContent).toBe(
    action === "manage" ? managementTitle : undefined,
  );
  const introLinks = view.querySelectorAll<HTMLAnchorElement>('a[href="/supporter"]');
  expect(introLinks).toHaveLength(showsIntro ? 1 : 0);
  if (showsIntro) {
    const intro = introLinks[0]!;
    expect(intro.matches(introLinkSelector)).toBe(true);
    expect(intro.tabIndex).toBe(0);
    expect(
      [...intro.querySelectorAll("img")].map((image) => [image.getAttribute("src"), image.alt]),
    ).toEqual([["/assets/brand/tetraboard-mark.svg", ""]]);
    expect(intro.querySelector(".brand-wordmark")?.getAttribute("aria-hidden")).toBe("true");
    expect(intro.textContent).toBe("Premium");
    expect(intro.querySelector("a, button, input, select, textarea, [tabindex]")).toBeNull();
    if (action === "confirm") {
      act(() => intro.focus());
      expect(document.activeElement).toBe(intro);
      act(() => intro.click());
      expect(view.querySelector("output")?.textContent).toBe("/supporter");
    }
  }
  if (action === "review")
    expect(view.querySelector('a[href="mailto:support@tetraboard.net"]')).not.toBeNull();
});

test("マイページのサポーターロゴは選んだゲームのテーマの中に出る", async () => {
  const view = render(profilePage("/account"));
  respondOffer("confirm");
  await flush();
  const wordmark = () => view.querySelector(`${introLinkSelector} .brand-wordmark-board.bg-brand`)!;
  expect(wordmark().closest('[class*="game-theme-"]')).toBeNull();

  press(view, "四人将棋");
  expect(wordmark().closest(".game-theme-four-shogi")).not.toBeNull();

  press(view, "五目並べ");
  expect(wordmark().closest(".game-theme-gomoku")).not.toBeNull();
});

test("案内リンクの表示中もプロフィール編集とアカウント設定を使える", async () => {
  const view = render(profilePage("/account"));
  respondOffer("confirm");
  await flush();
  expect(view.querySelector(introLinkSelector)).not.toBeNull();
  expect(view.querySelector('a[href="/account/settings"]')?.textContent).toBe("アカウント設定");
  press(view, "プロフィールを編集");
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain("プロフィールを編集");
});

test("運営確認中も管理可能なら資格と契約管理を表示する", async () => {
  const view = render(profilePage("/account"));
  respondOffer("review", true);
  await flush();
  memberships()[0]!.respond(active);
  await flush();
  expect(view.textContent).toContain("運営の確認待ちです");
  expect(view.textContent).toContain(managementTitle);
  expect(view.textContent).toContain("サポーター（日本時間の2027年1月2日まで）");
  expect(offers()).toHaveLength(1);
});

test("初回 offer の取得に失敗したら導線を出さない", async () => {
  const view = render(profilePage("/account"));
  offers()[0]!.respond({}, 503);
  await flush();
  expect(view.textContent).not.toContain("サポーター");
  expect(view.querySelector('a[href="/supporter"]')).toBeNull();
  expect(memberships()).toHaveLength(0);
});

test("通常のマイページでは offer と資格が別の viewerRef なら両方を表示しない", async () => {
  const view = render(profilePage("/account"));
  respondOffer("manage");
  await flush();
  memberships()[0]!.respond({ ...active, viewerRef: otherViewerRef });
  await flush();
  expect(view.textContent).not.toContain(managementTitle);
  expect(view.textContent).not.toContain("サポーター（日本時間");
});

test.each([
  ["通常の表示", "/account", false, false],
  ["bfcache の復元", "/account?supporter=return", false, true],
  ["同じ本人の別セッション", "/account?supporter=return", true, false],
  ["focus の再確認と並行", "/account", false, true],
] as const)(
  "%s で遅着した本人確認と異なる viewerRef の決済表示を保留する",
  async (caseName, entry, sameUser, revalidate) => {
    const fromCheckout = entry.includes("supporter");
    if (fromCheckout) saveReturn();
    const view = renderCheckoutReturn(entry);
    let sessionIndex = 0;
    if (revalidate) {
      respondSession(sessionIndex++, firstUser);
      await flush();
      if (caseName === "bfcache の復元") restoreFromBfcache();
      else focusAfterSessionInterval();
      await flush();
    }
    // Cookie が切り替わった後に、先に開始していた P の本人確認が返ります。
    respondSession(sessionIndex++, firstUser);
    await flush();
    const lateOffer = offers().length - 1;
    const oldMemberships = memberships().length;
    respondOffer("manage", true, lateOffer, otherViewerRef);
    if (fromCheckout && !revalidate)
      memberships()
        .at(-1)!
        .respond({ ...active, viewerRef: otherViewerRef });
    await flush();
    expect(view.querySelector("h1")?.textContent).toBe(firstUser.name);
    expect(view.textContent).not.toContain(heading);
    expect(view.textContent).not.toContain(managementTitle);
    expect(view.textContent).not.toContain("2027年1月2日");
    expect(memberships()).toHaveLength(oldMemberships);
    expect(sessionReads()).toHaveLength(sessionIndex + 1);

    const currentUser = sameUser ? firstUser : nextUser;
    respondSession(sessionIndex, currentUser, otherViewerRef);
    await flush();
    respondOffer("manage", true, lateOffer + 1, otherViewerRef);
    await flush();
    memberships()[oldMemberships]!.respond({ ...active, viewerRef: otherViewerRef });
    await flush();
    expect(view.querySelector("h1")?.textContent).toBe(currentUser.name);
    expect(view.textContent).toContain("サポーター（日本時間の2027年1月2日まで）");
    expect(view.textContent).toContain(managementTitle);
  },
);

test("旧形式の本人確認は一度だけ取り直し、参照値がなければ資格・管理の照会を保留する", async () => {
  const view = renderCheckoutReturn("/account");
  sessionReads()[0]!.respond({ user: firstUser });
  await flush();
  expect(sessionReads()).toHaveLength(2);
  expect(offers()).toHaveLength(0);
  sessionReads()[1]!.respond({ user: firstUser });
  await flush();
  expect(sessionReads()).toHaveLength(2);
  expect(memberships()).toHaveLength(0);
  expect(view.textContent).not.toContain(managementTitle);
});

test("契約管理の GET が本人確認と異なるときは、別の契約の操作を表示しない", async () => {
  const view = renderCheckoutReturn("/account/supporter");
  respondSession(0, firstUser);
  await flush();
  reads()[0]!.respond({ ...ready, viewerRef: otherViewerRef });
  await flush();
  expect(view.textContent).not.toContain("解約内容を確認");
  expect(view.textContent).not.toContain("支払い済み期限");
  expect(sessionReads()).toHaveLength(2);
  respondSession(1, nextUser, otherViewerRef);
  await flush();
  reads()[1]!.respond({ ...ready, viewerRef: otherViewerRef });
  await flush();
  expect(view.textContent).toContain("解約内容を確認");
  expect(posts()).toHaveLength(0);
});

test.each(["解約", "カード変更"])(
  "%s の応答も本人確認と照合して異なるセッションの結果を保留する",
  async (operation) => {
    const assign = spyOn(window.location, "assign").mockImplementation(() => {});
    try {
      const view = renderCheckoutReturn("/account/supporter");
      respondSession(0, firstUser);
      await flush();
      reads()[0]!.respond({
        ...ready,
        cardUpdateAvailable: true,
        cardUpdateToken: "payment-method",
      });
      await flush();
      if (operation === "解約") press(view, "解約内容を確認");
      press(view, operation === "解約" ? "解約を申し込む" : "カードを変更");
      const request = requests.find(
        ({ url, init }) => url.startsWith("/api/account/supporter/") && init.method === "POST",
      );
      expect(request).toBeDefined();
      request!.respond(
        operation === "解約"
          ? { ...pending, viewerRef: otherViewerRef }
          : { url: "https://billing.stripe.com/p/session/test", viewerRef: otherViewerRef },
        operation === "解約" ? 202 : 200,
      );
      await flush();
      expect(sessionReads()).toHaveLength(2);
      expect(assign).not.toHaveBeenCalled();
      expect(view.textContent).not.toContain("解約の状態を確認中です。");
      expect(view.textContent).not.toContain("支払い済み期限");
    } finally {
      assign.mockRestore();
    }
  },
);
