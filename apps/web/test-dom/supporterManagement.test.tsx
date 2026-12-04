import { expect, test } from "bun:test";
import type { SupporterManagement } from "@tetraboard/protocol";
import { MemoryRouter } from "react-router";
import { AccountContext } from "../src/features/account/useAccount";
import { advanceAccountRequestGeneration } from "../src/features/account/accountRequestScope";
import { SupporterManagementPage } from "../src/features/account/SupporterManagementPage";
import { profile } from "../test/fixtures/account";
import { flush, press, render, requests, rerender } from "./harness";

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
const firstUser = { ...profile, profileId: "profile-a" };
const nextUser = { ...profile, profileId: "profile-b" };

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
