import { expect, test } from "bun:test";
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
import { act, clock, flush, press, render, requests, rerender } from "./harness";

const path = "/api/account/supporter/cancel";
const pendingDate = "2026-12-03T08:00:00Z";
const ready = {
  state: "ready",
  paidThrough: "2026-12-31T23:00:00Z",
  acceptedAt: null,
  stripeConfirmedAt: null,
  membership: { active: true, until: "2027-01-01T23:00:00Z" },
  cardUpdateAvailable: false,
  confirmationToken: "confirmation-a",
} satisfies SupporterManagement;
const pending = {
  ...ready,
  state: "pending",
  acceptedAt: pendingDate,
  confirmationToken: "retry-a",
} satisfies SupporterManagement;

const posts = () =>
  requests.filter((request) => request.url === path && request.init.method === "POST");
const reads = () =>
  requests.filter((request) => request.url === path && request.init.method !== "POST");
const firstUser = { ...profile, profileId: "10000000-0000-4000-8000-000000000001" };
const nextUser = { ...profile, profileId: "10000000-0000-4000-8000-000000000002" };

function page(user = firstUser, generation = 1) {
  return (
    <MemoryRouter>
      <AccountContext.Provider
        value={{
          user,
          loading: false,
          error: null,
          identityGeneration: generation,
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
  expect(view.textContent).toContain("日割り返金はありません");
  expect(posts()).toHaveLength(0);
  press(view, "解約内容を確認");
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
const inactive = { active: false, until: null, cancelAtPeriodEnd: false };
const active = { active: true, until: "2027-01-01T23:02:00Z", cancelAtPeriodEnd: true };
const offers = () => requests.filter(({ url }) => url === offerPath);
const memberships = () => requests.filter(({ url }) => url === membershipPath);
const sessionReads = () => requests.filter(({ url }) => url === "/api/account/session");

async function confirmReturnSession(index: number, user: typeof firstUser | null = firstUser) {
  expect(sessionReads()).toHaveLength(index + 1);
  sessionReads()[index]!.respond({ user });
  await flush();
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
) {
  return (
    <MemoryRouter initialEntries={[entry]}>
      <AccountContext.Provider
        value={{
          user,
          loading,
          error: null,
          identityGeneration: generation,
          refresh: async () => {},
          update: () => {},
        }}
      >
        <Routes>
          <Route path="/account" element={<ProfilePage />} />
          <Route path="/login" element={<p>ログイン先</p>} />
        </Routes>
        <NavigationProbe />
      </AccountContext.Provider>
    </MemoryRouter>
  );
}

function respondOffer(action: SupporterOffer["action"], managementAvailable?: boolean, index = 0) {
  offers()[index]!.respond({ action, managementAvailable });
}

test.each(["return", "cancel"])(
  "%s から同じ本人へ戻った場合にクエリを置換で消し資格を照会する",
  async (kind) => {
    saveSupporterCheckoutReturn(firstUser.profileId);
    const view = render(profilePage(`/account?supporter=${kind}&keep=1`, firstUser, 1, true));
    await flush();
    expect(view.querySelector("output")?.textContent).toBe("/account?keep=1");
    expect(view.querySelector("output")?.dataset.operation).toBe("REPLACE");
    expect(sessionStorage.getItem(storageKey)).not.toBeNull();
    expect(memberships()).toHaveLength(0);
    rerender(view, profilePage(`/account?supporter=${kind}&keep=1`));
    await flush();
    expect(sessionStorage.getItem(storageKey)).toBeNull();
    expect(view.textContent).toContain("今回の申込");
    expect(view.textContent).toContain("決済の結果を確認しています。");
    memberships()[0]!.respond(active);
    await flush();
    await confirmReturnSession(0);
    respondOffer("manage");
    await flush();
    await confirmReturnSession(1);
    expect(view.textContent).toContain(
      "サポーターの資格が有効です（日本時間の2027年1月2日 8:02まで）。",
    );
    expect(view.textContent).not.toMatch(/成功しました|失敗しました|中止しました/);
    expect(view.querySelector('a[href="/account/supporter"]')?.textContent).toBe("契約管理へ");
    expect(offers()).toHaveLength(1);
    expect(memberships()).toHaveLength(1);
  },
);

test.each(["別の本人", "記録なし", "期限切れ", "壊れた記録", "未ログイン", "ゲスト"])(
  "%s では今回の申込を出さない",
  async (condition) => {
    if (condition !== "記録なし")
      saveSupporterCheckoutReturn(
        condition === "別の本人" ? nextUser.profileId : firstUser.profileId,
      );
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
    expect(view.textContent).not.toContain("今回の申込");
    if (!user) {
      expect(view.querySelector("output")?.textContent).toBe("/login");
    } else {
      respondOffer("confirm");
      await flush();
      expect(view.textContent).toContain("サポーターについて");
      expect(offers()).toHaveLength(1);
    }
  },
);

test("照合待ちは5・10・20・30秒後に読む。最後に offer を取得し手動で両方を確認できる", async () => {
  saveSupporterCheckoutReturn(firstUser.profileId);
  const view = render(profilePage("/account?supporter=return"));
  await flush();
  for (const [index, wait] of [5_000, 10_000, 20_000, 30_000].entries()) {
    memberships()[index]!.respond(inactive);
    await flush();
    await confirmReturnSession(index);
    expect(view.textContent).toContain("決済の結果を確認しています。");
    expect(offers()).toHaveLength(0);
    clock.advance(wait - 1);
    expect(memberships()).toHaveLength(index + 1);
    clock.advance(1);
    await flush();
    expect(memberships()).toHaveLength(index + 2);
  }
  memberships()[4]!.respond(inactive);
  await flush();
  await confirmReturnSession(4);
  respondOffer("resume");
  await flush();
  await confirmReturnSession(5);
  expect(view.textContent).toContain("まだ確認できていません。");
  expect(view.textContent).toContain("申込みの画面へ");
  expect(offers()).toHaveLength(1);
  press(view, "状態を確認");
  expect(memberships()).toHaveLength(6);
  expect(offers()).toHaveLength(2);
  memberships()[5]!.respond(active);
  respondOffer("manage", true, 1);
  await flush();
  await confirmReturnSession(6);
  await confirmReturnSession(7);
  expect(view.textContent).toContain("サポーターの資格が有効です");
  clock.advance(65_000);
  expect(memberships()).toHaveLength(6);
});

test("照合待ちの読み直しで資格が有効になれば以降の予約を止める", async () => {
  saveSupporterCheckoutReturn(firstUser.profileId);
  const view = render(profilePage("/account?supporter=return"));
  await flush();
  memberships()[0]!.respond(inactive);
  await flush();
  await confirmReturnSession(0);
  clock.advance(5_000);
  await flush();
  memberships()[1]!.respond(active);
  await flush();
  await confirmReturnSession(1);
  expect(view.textContent).toContain("サポーターの資格が有効です");
  respondOffer("manage");
  await flush();
  await confirmReturnSession(2);
  clock.advance(65_000);
  expect(memberships()).toHaveLength(2);
  expect(offers()).toHaveLength(1);
});

test("本人を切り替えると資格照会とタイマーを止め、遅着による表示や遷移をしない", async () => {
  saveSupporterCheckoutReturn(firstUser.profileId);
  const view = render(profilePage("/account?supporter=return"));
  await flush();
  memberships()[0]!.respond(inactive);
  await flush();
  await confirmReturnSession(0);
  clock.advance(5_000);
  await flush();
  advanceAccountRequestGeneration();
  rerender(view, profilePage("/account", nextUser, 2));
  expect(memberships()[1]!.init.signal?.aborted).toBe(true);
  memberships()[1]!.respond(active);
  respondOffer("closed");
  await flush();
  clock.advance(65_000);
  expect(memberships()).toHaveLength(2);
  expect(offers()).toHaveLength(1);
  expect(view.textContent).not.toContain("今回の申込");
  expect(view.textContent).not.toContain("サポーターの資格が有効です");
  expect(view.querySelector("output")?.textContent).toBe("/account");
});

test("Stripe から戻る場合は登録の復帰先へ移動しない", async () => {
  saveRegistrationReturn({ path: "/games/four-shogi" }, true);
  saveSupporterCheckoutReturn(firstUser.profileId);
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
  const session = requests.find(({ url }) => url === "/api/account/session")!;
  session.respond({ user: firstUser });
  await flush();
  expect(view.querySelector("output")?.textContent).toBe("/account");
  expect(view.querySelector("output")?.dataset.operation).toBe("REPLACE");
  expect(view.textContent).not.toContain("登録の復帰先");
  expect(view.textContent).toContain("今回の申込");
});

test("フォーカス復帰で同じ本人を確認し直したときは新しい要求で資格を確認する", async () => {
  saveSupporterCheckoutReturn(firstUser.profileId);
  const view = render(
    <MemoryRouter initialEntries={["/account?supporter=return"]}>
      <Routes>
        <Route element={<AccountLayout />}>
          <Route path="/account" element={<ProfilePage />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
  await confirmReturnSession(0);
  act(() => window.dispatchEvent(new Event("focus")));
  await confirmReturnSession(1);
  expect(memberships()[0]!.init.signal?.aborted).toBe(true);
  memberships()[0]!.respond(inactive);
  memberships()[1]!.respond(active);
  await flush();
  await confirmReturnSession(2);
  respondOffer("manage");
  await flush();
  await confirmReturnSession(3);
  expect(view.textContent).toContain("今回の申込");
  expect(view.textContent).toContain("サポーターの資格が有効です");
  expect(offers()).toHaveLength(1);
});

test.each([
  ["link", "サポーターについて"],
  ["finish_registration", "サポーターについて"],
  ["confirm", "サポーターについて"],
  ["resume", "サポーターについて"],
  ["pending", "申込を確認しています"],
  ["review", "運営の確認待ちです"],
  ["manage", "サポーターの契約管理"],
  ["closed", null],
] as const)("マイページの %s の導線は offer 1回で出す", async (action, expected) => {
  const user = action === "link" ? { ...firstUser, isGuest: true } : firstUser;
  const view = render(profilePage("/account", user));
  respondOffer(action);
  await flush();
  expect(offers()).toHaveLength(1);
  if (expected) expect(view.textContent).toContain(expected);
  else expect(view.textContent).not.toContain("サポーター");
  if (action === "manage") {
    memberships()[0]!.respond(active);
    await flush();
    expect(view.textContent).toContain("サポーター（日本時間の2027年1月2日まで）");
    expect(view.textContent).toContain("期間末で解約予定");
  } else {
    expect(memberships()).toHaveLength(0);
  }
  if (action === "review")
    expect(view.querySelector('a[href="mailto:support@tetraboard.net"]')).not.toBeNull();
});

test("運営確認中も管理可能なら資格と契約管理を表示する", async () => {
  const view = render(profilePage("/account"));
  respondOffer("review", true);
  await flush();
  memberships()[0]!.respond(active);
  await flush();
  expect(view.textContent).toContain("運営の確認待ちです");
  expect(view.textContent).toContain("サポーターの契約管理");
  expect(view.textContent).toContain("サポーター（日本時間の2027年1月2日まで）");
  expect(offers()).toHaveLength(1);
});

test("初回 offer の取得に失敗したら導線を出さない", async () => {
  const view = render(profilePage("/account"));
  offers()[0]!.respond({}, 503);
  await flush();
  expect(view.textContent).not.toContain("サポーター");
  expect(memberships()).toHaveLength(0);
});

test("別タブで本人が変わったら読み直した資格を出さず、カードと待機を終了する", async () => {
  saveSupporterCheckoutReturn(firstUser.profileId);
  const view = render(profilePage("/account?supporter=return"));
  await flush();
  memberships()[0]!.respond(inactive);
  await flush();
  await confirmReturnSession(0);
  clock.advance(5_000);
  await flush();
  memberships()[1]!.respond(active);
  await flush();
  expect(view.textContent).not.toContain("サポーターの資格が有効です");
  await confirmReturnSession(1, nextUser);
  expect(view.textContent).not.toContain("今回の申込");
  expect(view.textContent).not.toContain("サポーターの資格が有効です");
  expect(view.querySelector("output")?.textContent).toBe("/account");
  clock.advance(65_000);
  expect(memberships()).toHaveLength(2);
  expect(offers()).toHaveLength(0);
});

test("最後の offer の取得中に本人が変わったら再開の案内を出さない", async () => {
  saveSupporterCheckoutReturn(firstUser.profileId);
  const view = render(profilePage("/account?supporter=return"));
  await flush();
  for (const [index, wait] of [5_000, 10_000, 20_000, 30_000, 0].entries()) {
    memberships()[index]!.respond(inactive);
    await flush();
    await confirmReturnSession(index);
    clock.advance(wait);
    await flush();
  }
  respondOffer("resume");
  await flush();
  expect(view.textContent).not.toContain("申込みの画面へ");
  await confirmReturnSession(5, null);
  expect(view.textContent).not.toContain("今回の申込");
  expect(view.textContent).not.toContain("サポーターについて");
  expect(view.querySelector("output")?.textContent).toBe("/account");
  expect(offers()).toHaveLength(1);
});
