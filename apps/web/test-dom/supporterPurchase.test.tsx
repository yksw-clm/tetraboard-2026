import { expect, spyOn, test } from "bun:test";
import type { SupporterOffer } from "@tetraboard/protocol";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { ProfilePage } from "../src/features/account/AccountPages";
import { AccountLayout } from "../src/features/account/AccountSession";
import { advanceAccountRequestGeneration } from "../src/features/account/accountRequestScope";
import {
  readRegistrationReturn,
  saveRegistrationReturn,
} from "../src/features/account/registrationReturn";
import { AccountContext } from "../src/features/account/useAccount";
import { saveSupporterSetupReturn } from "../src/features/account/supporterCheckoutReturn";
import { SupporterPage } from "../src/features/supporter/SupporterPage";
import { updatePageMetadata } from "../src/seo/pageMetadata";
import { profile } from "../test/fixtures/account";
import {
  focusAfterSessionInterval,
  act,
  clock,
  denyStorage,
  enter,
  flush,
  press,
  render,
  requests,
  rerender,
} from "./harness";

const service = "TetraBoard プレミアムサポーター";
const offerPath = "/api/account/supporter/offer";
const checkoutPath = "/api/account/supporter/checkout";
const storageKey = "tetraboard:supporter-checkout";
const setupKey = "tetraboard:supporter-setup-return";
const viewerRef = "abcdefghijklmnopqrstuv";
const otherViewerRef = "ABCDEFGHIJKLMNOPQRSTUV";
const firstUser = { ...profile, profileId: "10000000-0000-4000-8000-000000000001" };
const otherUser = { ...profile, profileId: "10000000-0000-4000-8000-000000000002" };
const confirm: SupporterOffer = {
  action: "confirm",
  sale: "sandbox",
  service,
  amount: 480,
  currency: "JPY",
  interval: "month",
  quantity: 1,
  offerVersion: "fixture-version",
  confirmationToken: "fixture-token",
  viewerRef,
  summary: [{ label: "料金", value: "月額480円" }],
  terms: "従来形式の条件",
  benefits: [],
  transferConsent: null,
  documents: [
    { path: "/terms", label: "利用規約", version: "1" },
    { path: "/privacy", label: "プライバシーポリシー", version: "1" },
    { path: "/commerce-disclosure", label: "特定商取引法に基づく表記", version: "1" },
  ],
};
const transfer = { version: "stripe-1", text: "Stripe への提供に同意します。" };
const reads = () => requests.filter(({ url }) => url === offerPath);
const posts = () => requests.filter(({ url }) => url === checkoutPath);
const sessions = () => requests.filter(({ url }) => url === "/api/account/session");
function respondSession(
  index: number,
  user:
    | typeof firstUser
    | null
    | (Omit<typeof firstUser, "username" | "profileId"> & { username: null; profileId: null }),
  ref = viewerRef,
) {
  sessions()
    .at(index)!
    .respond(
      { user },
      200,
      user && !("isGuest" in user && user.isGuest) ? { "X-Supporter-Viewer-Ref": ref } : {},
    );
}
const checkboxes = (view: HTMLElement) => [
  ...view.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
];
const checkoutButton = (view: HTMLElement) =>
  [...view.querySelectorAll("button")].find(
    (button) => button.textContent === "Stripe で支払いへ進む",
  )!;
const confirmationVisible = (view: HTMLElement) =>
  view.querySelector("h1")?.textContent === `${service}の申込内容の最終確認`;
const click = (element: HTMLElement) => act(() => element.click());

function page(user: typeof firstUser | null = firstUser, identityGeneration = 1) {
  return (
    <MemoryRouter initialEntries={["/supporter"]}>
      <AccountContext.Provider
        value={{
          user,
          loading: false,
          error: null,
          identityGeneration,
          isConfirmedSession: () => true,
          sessionViewerRef: user && !("isGuest" in user && user.isGuest) ? viewerRef : undefined,
          refresh: async () => {},
          update: () => {},
        }}
      >
        <SupporterPage />
      </AccountContext.Provider>
    </MemoryRouter>
  );
}

async function showOffer(data: SupporterOffer = confirm) {
  const view = render(page());
  reads()[0]!.respond(data);
  await flush();
  return view;
}

function submitCheckout(view: HTMLElement) {
  press(view, "申込内容を確認する");
  for (const checkbox of checkboxes(view)) click(checkbox);
  press(view, "Stripe で支払いへ進む");
}

async function startCheckout(data: SupporterOffer = confirm) {
  const view = await showOffer(data);
  submitCheckout(view);
  return view;
}

test.each([
  ["link", "連携して申し込む"],
  ["finish_registration", "設定を続ける"],
  ["confirm", "申込内容を確認する"],
  ["resume", "前回の申込を再開できます。"],
  ["pending", "申込みの状態を確認しています。"],
  ["manage", "管理できる契約があります。"],
  ["review", "申込みの内容を運営が確認しています。"],
  ["closed", `現在、${service}の申込みを受け付けていません。`],
] as const)("offer の action が %s の場合に案内を出す", async (action, text) => {
  const view = render(page(action === "link" ? null : firstUser));
  reads()[0]!.respond({
    ...confirm,
    action,
    sale: "closed",
    viewerRef: action === "link" ? undefined : viewerRef,
  });
  await flush();
  expect(view.textContent).toContain(text);
  expect(reads()).toHaveLength(1);
  expect(reads()[0]!.init.cache).toBe("no-store");
  if (action === "closed") {
    expect(view.querySelector("h1")?.textContent).toBe(service);
    const main = view.querySelector("main")!;
    expect(
      main.querySelector('img[src="/assets/brand/tetraboard-mark.svg"][alt=""]'),
    ).not.toBeNull();
    expect(main.querySelector('img[src="/favicon.ico"]')).toBeNull();
    expect(main.querySelector('.brand-wordmark[aria-hidden="true"]')).not.toBeNull();
    expect(view.querySelector("main")?.textContent).toContain("Premium");
    expect(view.querySelector("#supporter-current-benefits + p")?.textContent).toBe(
      "特典は今後も追加予定です。",
    );
    expect(
      [
        ...view.querySelectorAll(
          '[aria-labelledby="supporter-current-benefits"] ul[role="list"] > li > h3',
        ),
      ].map((heading) => heading.textContent),
    ).toEqual([
      "盤と駒・石の着せ替え",
      "アバターの金色の枠",
      "プロフィールのヘッダー画像",
      "サポーターバッジと連続月数",
      "共通ヘッダーの Premium 表示",
    ]);
    expect(view.querySelector('[aria-labelledby="supporter-offer-benefits"]')).toBeNull();
    expect(view.textContent).not.toContain("申込内容を確認する");
    expect(view.textContent).not.toContain("連携して申し込む");
  } else if (action === "link") {
    expect(view.textContent).toContain(
      `${service}の申込みには、GoogleまたはDiscordとの連携が必要です。`,
    );
    expect(
      view.querySelector(`button[aria-label="連携して申し込む（${service}）"]`),
    ).not.toBeNull();
    press(view, "連携して申し込む");
    await flush();
    expect(document.body.textContent).toContain(
      `${service}の申込みは、GoogleまたはDiscordと連携すると利用できます。`,
    );
  } else if (action === "finish_registration") {
    expect(view.querySelector('a[href="/account?guestMerge=1"]')?.textContent).toBe("設定を続ける");
  } else if (action === "confirm") {
    expect(
      view.querySelector(`button[aria-label="${service}の申込内容を確認する"]`),
    ).not.toBeNull();
  } else if (action === "manage") {
    expect(view.querySelector('a[href="/account/supporter"]')?.textContent).toBe(
      `${service}の契約管理へ`,
    );
  } else if (action === "pending") {
    press(view, "状態を確認");
    expect(reads()).toHaveLength(2);
  } else if (action === "review") {
    expect(view.querySelector('a[href^="mailto:"]')?.getAttribute("href")).toBe(
      "mailto:support@tetraboard.net",
    );
  }
});

test("X が使える環境ではサポーターの連携案内に X を含める", async () => {
  const meta = document.createElement("meta");
  meta.name = "tetraboard-login-providers";
  meta.content = "google twitter discord";
  document.head.append(meta);
  try {
    const view = render(page(null));
    reads()[0]!.respond({ ...confirm, action: "link", sale: "closed", viewerRef: undefined });
    await flush();
    expect(view.textContent).toContain(
      `${service}の申込みには、Google、XまたはDiscordとの連携が必要です。`,
    );
  } finally {
    meta.remove();
  }
});

test("取得に失敗した場合は申込を出さず、再試行で offer だけを取得する", async () => {
  const view = render(page());
  reads()[0]!.respond({}, 503);
  await flush();
  expect(view.textContent).toContain("ログインしていない人にも枠が見えます");
  expect(view.textContent).toContain(
    "マイページの「プロフィールを編集」でいつでもオン・オフを切り替えられます",
  );
  expect(view.querySelector('[role="alert"]')?.textContent).toBe("状態を確認できませんでした。");
  expect(view.textContent).not.toContain("申込内容を確認する");
  press(view, "再試行");
  reads()[1]!.respond(confirm);
  await flush();
  expect(view.textContent).toContain("申込内容を確認する");
  expect(posts()).toHaveLength(0);
});

test("着せ替えの見本は6セットの外観を代替テキストで説明し、画像の失敗時もラベルを残す", async () => {
  const view = await showOffer({ ...confirm, action: "closed", sale: "closed" });
  const appearance = [...view.querySelectorAll("h3")]
    .find((heading) => heading.textContent === "盤と駒・石の着せ替え")!
    .closest("li")!;
  const gameGroups = [...appearance.querySelectorAll("h4")];
  expect(gameGroups.map((heading) => heading.textContent)).toEqual([
    "将棋",
    "リバーシ",
    "五目並べ",
  ]);
  const images = [...appearance.querySelectorAll("img")];
  expect(images.map((img) => img.getAttribute("src"))).toEqual([
    "/assets/supporter/shogi-futamoji.webp",
    "/assets/supporter/shogi-dark.webp",
    "/assets/supporter/reversi-walnut.webp",
    "/assets/supporter/reversi-slate.webp",
    "/assets/supporter/gomoku-celadon.webp",
    "/assets/supporter/gomoku-indigo.webp",
  ]);
  expect(images.map((img) => img.alt)).toEqual([
    "黄土色の盤に、王将や歩兵と書かれた黄色い駒",
    "白い罫線の墨色の盤に、白字の黒い駒",
    "茶色の木目の盤に、縁に溝のある黒石と白石",
    "青灰色の盤に、明るい縁取りの平たい黒石と白石",
    "淡い緑の盤に、つやのない黒石と乳白色の石",
    "濃紺の盤に、明るい縁とつやのある黒石と白石",
  ]);
  act(() => {
    for (const image of images) image.dispatchEvent(new Event("error"));
  });
  expect(
    gameGroups.map((heading) =>
      [...heading.parentElement!.querySelectorAll("figcaption")].map((label) => label.textContent),
    ),
  ).toEqual([
    ["二文字", "ダーク"],
    ["ウォールナット", "スレート"],
    ["青磁", "夜藍"],
  ]);
  expect(appearance.querySelector("a, button, input, select, textarea, [tabindex]")).toBeNull();
});

test.each([null, { ...firstUser, isGuest: true }])(
  "連携開始時に /supporter を復帰先に保存する %j",
  async (user) => {
    const assign = spyOn(window.location, "assign").mockImplementation(() => {});
    try {
      const view = render(page(user));
      reads()[0]!.respond({ ...confirm, action: "link", viewerRef: undefined });
      await flush();
      press(view, "連携して申し込む");
      await flush();
      press(document.querySelector<HTMLElement>('[role="dialog"]')!, "Googleで続ける");
      await flush();
      const oauth = requests.find(({ url }) => url === "/api/auth/sign-in/social")!;
      expect(JSON.parse(String(oauth.init.body))).toMatchObject({
        provider: "google",
        analytics: { entry: "account-link" },
      });
      expect(readRegistrationReturn()).toMatchObject({ path: "/supporter", oauthStarted: true });
      oauth.respond({ url: "https://accounts.google.com/o/oauth2/auth" });
      await flush();
      expect(assign).toHaveBeenCalledWith("https://accounts.google.com/o/oauth2/auth");
    } finally {
      assign.mockRestore();
    }
  },
);

test("条件と実在する特典を表示し、各段階で3文書を新しいタブで開く", async () => {
  const view = await showOffer({ ...confirm, benefits: ["版に含まれる特典"] });
  const currentBenefits = view.querySelector('[aria-labelledby="supporter-current-benefits"]');
  const offerBenefits = view.querySelector('[aria-labelledby="supporter-offer-benefits"]');
  expect(view.querySelector("dl")?.textContent).toContain("料金月額480円");
  expect(view.textContent).toContain("月額480円（支払総額）");
  expect(currentBenefits?.textContent).not.toContain("版に含まれる特典");
  expect([...offerBenefits!.querySelectorAll("li")].map((item) => item.textContent)).toEqual([
    "版に含まれる特典",
  ]);
  function documents() {
    const links = [...view.querySelectorAll<HTMLAnchorElement>('a[target="_blank"]')].filter(
      (link) => link.textContent?.includes("新しいタブで開きます"),
    );
    expect(links.map((link) => [link.getAttribute("href"), link.rel])).toEqual(
      confirm.documents.map(({ path }) => [path, "noopener"]),
    );
  }
  documents();
  press(view, "申込内容を確認する");
  expect(view.querySelector('[aria-labelledby="supporter-offer-benefits"]')?.textContent).toContain(
    "版に含まれる特典",
  );
  documents();
});

test("旧 offer は従来の条件と現在の特典紹介を表示し、申込時の特典の節を省く", async () => {
  const legacyService = "TetraBoard サポーター";
  const view = await showOffer({
    ...confirm,
    action: "resume",
    service: legacyService,
    summary: undefined,
    benefits: undefined,
  });
  expect(view.querySelector("h1")?.textContent).toBe(service);
  expect(view.textContent).toContain("従来形式の条件");
  expect(view.querySelector('[aria-labelledby="supporter-current-benefits"]')).not.toBeNull();
  expect(view.querySelector('[aria-labelledby="supporter-offer-benefits"]')).toBeNull();
  press(view, "申込内容を確認する");
  expect(view.querySelector("h1")?.textContent).toBe(`${legacyService}の申込内容の最終確認`);
  expect(view.textContent).toContain("従来形式の条件");
});

test("申込みと契約管理のタブにはサービス名を表示し、どちらも検索対象外にする", () => {
  for (const [path, title] of [
    ["/supporter", service],
    ["/account/supporter/", `${service}の契約管理`],
  ] as const) {
    updatePageMetadata(path);
    expect(document.title).toBe(title);
    expect(document.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe(
      "noindex,follow",
    );
  }
});

test("未同意、訂正、中止では送信せず、段階の見出しへフォーカスを移す", async () => {
  const view = await showOffer({ ...confirm, transferConsent: transfer });
  for (const exit of ["戻って内容を確かめる", "申し込まない"]) {
    press(view, "申込内容を確認する");
    expect(document.activeElement?.textContent).toBe(`${service}の申込内容の最終確認`);
    expect(checkboxes(view).map(({ checked }) => checked)).toEqual([false, false]);
    expect(view.textContent).toContain("同意の欄にチェックを入れると進めます。");
    expect(checkoutButton(view).disabled).toBe(true);
    click(checkoutButton(view));
    click(checkboxes(view)[0]!);
    expect(checkoutButton(view).disabled).toBe(true);
    click(checkoutButton(view));
    click(checkboxes(view)[1]!);
    expect(checkoutButton(view).disabled).toBe(false);
    press(view, exit);
    expect(document.activeElement?.textContent).toBe(confirm.service);
    expect(posts()).toHaveLength(0);
  }
});

test.each([null, transfer])(
  "必要な同意だけを送信し、連打は1件に絞る %j",
  async (transferConsent) => {
    const view = await showOffer({ ...confirm, transferConsent });
    press(view, "申込内容を確認する");
    expect(checkboxes(view)).toHaveLength(transferConsent ? 2 : 1);
    for (const checkbox of checkboxes(view)) click(checkbox);
    const button = checkoutButton(view);
    act(() => {
      button.click();
      button.click();
    });
    rerender(view, page());
    expect(posts()).toHaveLength(1);
    expect(posts()[0]!.init.headers).toEqual({ "Content-Type": "application/json" });
    expect(JSON.parse(String(posts()[0]!.init.body))).toEqual({
      offerVersion: confirm.offerVersion,
      confirmationToken: confirm.confirmationToken,
      termsAccepted: true,
      ...(transferConsent
        ? { transferConsent: { version: transfer.version, accepted: true } }
        : {}),
    });
  },
);

test.each([
  ["https://checkout.stripe.com/c/pay/test", true],
  ["https://checkout.stripe.com.example.test/c/pay/test", false],
  ["http://checkout.stripe.com/c/pay/test", false],
  ["blob:https://checkout.stripe.com/fixture", false],
] as const)("Checkout の URL を検証する %s", async (url, allowed) => {
  const assign = spyOn(window.location, "assign").mockImplementation(() => {
    expect(JSON.parse(sessionStorage.getItem(storageKey)!)).toEqual({
      profileId: firstUser.profileId,
      viewerRef,
      startedAt: Date.now(),
    });
  });
  try {
    const view = await startCheckout();
    posts()[0]!.respond({ url, viewerRef });
    await flush();
    if (allowed) {
      expect(assign).toHaveBeenCalledWith(url);
      expect(Object.keys(JSON.parse(sessionStorage.getItem(storageKey)!)).sort()).toEqual([
        "profileId",
        "startedAt",
        "viewerRef",
      ]);
    } else {
      expect(assign).not.toHaveBeenCalled();
      expect(sessionStorage.getItem(storageKey)).toBeNull();
      expect(view.querySelector('[role="alert"]')?.textContent).toBe(
        "申込みを開始できませんでした。",
      );
    }
  } finally {
    assign.mockRestore();
  }
});

test("復帰の記録を保存できなくても Stripe へ進む", async () => {
  const assign = spyOn(window.location, "assign").mockImplementation(() => {});
  const storage = denyStorage();
  try {
    await startCheckout();
    const url = "https://checkout.stripe.com/c/pay/test";
    posts()[0]!.respond({ url, viewerRef });
    await flush();
    expect(assign).toHaveBeenCalledWith(url);
    expect(sessionStorage.getItem(storageKey)).toBeNull();
  } finally {
    storage.mockRestore();
    assign.mockRestore();
  }
});

test("viewerRef のない旧形式の offer は購入案内と送信を保留する", async () => {
  const view = sessionPage();
  respondSession(0, firstUser);
  await flush();
  reads()[0]!.respond({ ...confirm, viewerRef: undefined });
  await flush();
  expect(sessions()).toHaveLength(2);
  expect(view.textContent).not.toContain("申込内容を確認する");
  respondSession(1, firstUser);
  await flush();
  reads()[1]!.respond({ ...confirm, viewerRef: undefined });
  await flush();
  expect(sessions()).toHaveLength(2);
  expect(view.textContent).not.toContain("申込内容を確認する");
  expect(posts()).toHaveLength(0);
});

test.each([
  ["2", 2_000],
  ["tomorrow", 10_000],
] as const)("202 は Retry-After %s を待って offer を1回読み、再送しない", async (header, delay) => {
  const view = await startCheckout();
  posts()[0]!.respond({ code: "processing", viewerRef }, 202, { "Retry-After": header });
  await flush();
  expect(view.querySelector('[role="status"]')?.textContent).toBe("決済画面を準備しています。");
  clock.advance(delay - 1);
  expect(reads()).toHaveLength(1);
  clock.advance(1);
  await flush();
  expect(reads()).toHaveLength(2);
  reads()[1]!.respond({ ...confirm, action: "resume" });
  await flush();
  expect(confirmationVisible(view)).toBe(false);
  expect(view.textContent).toContain("申込みを再開できます。もう一度お進みください。");
  expect(view.textContent).toContain("申込内容を確認する");
  expect(posts()).toHaveLength(1);
});

test.each([
  ["closed", "申込みの受付が終了しました。"],
  [
    "confirmation_required",
    "条件が更新されたか、確認の期限が切れました。もう一度確認してください。",
  ],
] as const)("409 %s は説明へ戻って offer を取り直す", async (code, message) => {
  const view = await startCheckout();
  posts()[0]!.respond({ code, viewerRef }, 409);
  await flush();
  expect(view.querySelector('[role="alert"]')?.textContent).toBe(message);
  expect(confirmationVisible(view)).toBe(false);
  expect(reads()).toHaveLength(2);
  reads()[1]!.respond({ ...confirm, action: code === "closed" ? "closed" : "confirm" });
  await flush();
  if (code === "confirmation_required") {
    press(view, "申込内容を確認する");
    expect(checkboxes(view)[0]!.checked).toBe(false);
  }
  expect(posts()).toHaveLength(1);
});

test("409 review では最新の offer から利用可能な契約管理を表示する", async () => {
  const view = await startCheckout();
  posts()[0]!.respond({ code: "review", viewerRef }, 409);
  await flush();
  expect(confirmationVisible(view)).toBe(false);
  expect(view.querySelector('a[href="/account/supporter"]')).toBeNull();
  expect(reads()).toHaveLength(2);
  reads()[1]!.respond({ ...confirm, action: "review", managementAvailable: true });
  await flush();
  expect(view.textContent).toContain("申込みの内容を運営が確認しています。");
  expect(view.querySelector('a[href="mailto:support@tetraboard.net"]')).not.toBeNull();
  expect(view.querySelector('a[href="/account/supporter"]')).not.toBeNull();
  expect(view.textContent).not.toContain("申込内容を確認する");
});

test("503 は最終確認と同意を保持する", async () => {
  const view = await startCheckout({ ...confirm, transferConsent: transfer });
  posts()[0]!.respond({ viewerRef }, 503);
  await flush();
  expect(view.querySelector('[role="alert"]')?.textContent).toBe(
    "いまは申込みを開始できません。時間をおいてお試しください。",
  );
  expect(confirmationVisible(view)).toBe(true);
  expect(checkboxes(view).map(({ checked }) => checked)).toEqual([true, true]);
  expect(checkoutButton(view).disabled).toBe(false);
});

test.each([400, 403, 500])("%d はエラーを出し説明へ戻る", async (status) => {
  const view = await startCheckout();
  posts()[0]!.respond({ viewerRef }, status);
  await flush();
  expect(view.querySelector('[role="alert"]')?.textContent).toBe("申込みを開始できませんでした。");
  expect(confirmationVisible(view)).toBe(false);
});

test("401 で本人のログイン喪失を確認してから復帰先を保存しログインへ移る", async () => {
  function Path() {
    return <p>{useLocation().pathname}</p>;
  }
  const view = render(
    <MemoryRouter initialEntries={["/supporter"]}>
      <Routes>
        <Route element={<AccountLayout />}>
          <Route path="/supporter" element={<SupporterPage />} />
          <Route path="/login" element={<Path />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
  respondSession(0, firstUser);
  await flush();
  reads()[0]!.respond(confirm);
  await flush();
  press(view, "申込内容を確認する");
  click(checkboxes(view)[0]!);
  press(view, "Stripe で支払いへ進む");
  posts()[0]!.respond({}, 401);
  await flush();
  expect(sessions()).toHaveLength(2);
  expect(readRegistrationReturn()).toBeNull();
  respondSession(1, null);
  await flush();
  expect(view.textContent).toBe("/login");
  expect(readRegistrationReturn()).toMatchObject({ path: "/supporter", oauthStarted: false });
});

test("通信断の確認ボタンは POST せず offer を取り直す", async () => {
  const view = await startCheckout();
  posts()[0]!.reject(new TypeError("offline"));
  await flush();
  expect(view.querySelector('[role="alert"]')?.textContent).toBe(
    "結果を確認できません。状態を確認してください。",
  );
  expect(view.textContent).not.toContain("申込内容を確認する");
  press(view, "状態を確認");
  reads()[1]!.respond({ ...confirm, action: "manage" });
  await flush();
  expect(view.textContent).toContain("管理できる契約があります。");
  expect(posts()).toHaveLength(1);
});

test.each([
  [
    "別セッションの 409 closed と offer の 503",
    409,
    { code: "closed", viewerRef: otherViewerRef },
    "503",
  ],
  [
    "別セッションの 200",
    200,
    { url: "https://checkout.stripe.com/c/pay/other", viewerRef: otherViewerRef },
    "resume",
  ],
  ["別セッションの 202", 202, { code: "processing", viewerRef: otherViewerRef }, "resume"],
  ["旧形式の 409", 409, { code: "closed" }, "resume"],
  ["旧形式の 200", 200, { url: "https://checkout.stripe.com/c/pay/legacy" }, "resume"],
  [
    "再取得した offer も別セッション",
    409,
    { code: "review", viewerRef: otherViewerRef },
    "mismatch",
  ],
] as const)(
  "%s は Checkout の結果を保留して本人確認を一度行う",
  async (_label, status, body, nextOffer) => {
    const assign = spyOn(window.location, "assign").mockImplementation(() => {});
    try {
      const view = sessionPage();
      respondSession(0, firstUser);
      await flush();
      reads()[0]!.respond(confirm);
      await flush();
      submitCheckout(view);
      posts()[0]!.respond(body, status, { "Retry-After": "2" });
      await flush();
      expect(confirmationVisible(view)).toBe(false);
      expect(
        [...view.querySelectorAll('main [role="status"]')].map((status) => status.textContent),
      ).toEqual(["アカウントを確認しています。"]);
      expect(view.querySelector('[role="alert"]')).toBeNull();
      expect(sessions()).toHaveLength(2);
      expect(reads()).toHaveLength(1);
      clock.advance(2_000);
      await flush();
      expect(reads()).toHaveLength(1);
      expect(assign).not.toHaveBeenCalled();
      expect(sessionStorage.getItem(storageKey)).toBeNull();

      respondSession(1, otherUser, otherViewerRef);
      await flush();
      expect(reads()).toHaveLength(2);
      if (nextOffer === "resume")
        reads()[1]!.respond({ ...confirm, action: nextOffer, viewerRef: otherViewerRef });
      else if (nextOffer === "503") reads()[1]!.respond({}, 503);
      else reads()[1]!.respond(confirm);
      await flush();
      const alerts = [...view.querySelectorAll('main [role="alert"]')].map(
        (alert) => alert.textContent,
      );
      if (nextOffer === "resume") {
        expect(view.textContent).toContain("前回の申込を再開できます。");
        expect(alerts).toEqual([]);
      } else {
        expect(alerts).toEqual(["状態を確認できませんでした。"]);
        expect(view.textContent).toContain("再試行");
        expect(view.textContent).not.toContain("申込内容を確認する");
      }
      expect(view.textContent).not.toContain("申込みの受付が終了しました。");
      expect(view.textContent).not.toContain("申込みの内容を運営が確認しています。");
      expect(sessions()).toHaveLength(2);
      expect(posts()).toHaveLength(1);
    } finally {
      assign.mockRestore();
    }
  },
);

test("本人確認の参照値がないときに旧形式の 409 と 200 が届いても、理由を表示せず遷移しない", async () => {
  const assign = spyOn(window.location, "assign").mockImplementation(() => {});
  try {
    for (const [status, body] of [
      [409, { code: "closed" }],
      [200, { url: "https://checkout.stripe.com/c/pay/legacy" }],
    ] as const) {
      const view = sessionPage();
      respondSession(-1, firstUser);
      await flush();
      reads().at(-1)!.respond(confirm);
      await flush();
      submitCheckout(view);

      // フォーカスで再確認が始まると、現在の本人確認の参照値は消えます。
      focusAfterSessionInterval();
      await flush();
      posts().at(-1)!.respond(body, status);
      await flush();
      expect(view.querySelector('main [role="status"]')?.textContent).toBe(
        "アカウントを確認しています。",
      );
      expect(view.querySelector('main [role="alert"]')).toBeNull();
      expect(assign).not.toHaveBeenCalled();

      sessions().at(-1)!.respond({ user: firstUser });
      await flush();
      sessions().at(-1)!.respond({ user: firstUser });
      await flush();
      expect(view.querySelector('main [role="alert"]')?.textContent).toBe(
        "状態を確認できませんでした。",
      );
      expect(view.textContent).not.toContain("申込みの受付が終了しました。");
      expect(assign).not.toHaveBeenCalled();
      expect(sessionStorage.getItem(storageKey)).toBeNull();
      rerender(view, null);
    }
    expect(posts()).toHaveLength(2);
  } finally {
    assign.mockRestore();
  }
});

test("Checkout 応答を照合できず同じ本人に再確認しても、offer を取り直す", async () => {
  const view = sessionPage();
  respondSession(0, firstUser);
  await flush();
  reads()[0]!.respond(confirm);
  await flush();
  submitCheckout(view);
  posts()[0]!.respond({ code: "confirmation_required" }, 409);
  await flush();
  respondSession(1, firstUser);
  await flush();
  expect(reads()).toHaveLength(2);
  expect(view.textContent).not.toContain("申込内容を確認する");
  reads()[1]!.respond({ ...confirm, action: "manage" });
  await flush();
  expect(view.textContent).toContain("管理できる契約があります。");
  expect(view.querySelector('main [role="alert"]')).toBeNull();
  expect(sessions()).toHaveLength(2);
  expect(posts()).toHaveLength(1);
});

test.each([
  [200, { url: "https://checkout.stripe.com/c/pay/old", viewerRef }],
  [409, { code: "closed", viewerRef }],
] as const)("アカウント切替前の遅い %d で通知・画面遷移・記録をしない", async (status, body) => {
  const assign = spyOn(window.location, "assign").mockImplementation(() => {});
  try {
    const view = await startCheckout();
    advanceAccountRequestGeneration();
    rerender(view, page(otherUser, 2));
    expect(posts()[0]!.init.signal?.aborted).toBe(true);
    reads()[1]!.respond({ ...confirm, action: "closed" });
    posts()[0]!.respond(body, status);
    await flush();
    expect(confirmationVisible(view)).toBe(false);
    expect(view.textContent).toContain(`現在、${service}の申込みを受け付けていません。`);
    expect(view.querySelector('main [role="alert"]')).toBeNull();
    expect(assign).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(storageKey)).toBeNull();
  } finally {
    assign.mockRestore();
  }
});

function LocationProbe() {
  const { pathname, search } = useLocation();
  return (
    <output>
      {pathname}
      {search}
    </output>
  );
}

function sessionPage(path = "/supporter") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<AccountLayout />}>
          <Route path="/supporter" element={<SupporterPage />} />
          <Route path="/account" element={<ProfilePage />} />
          <Route path="/account/setup" element={<ProfilePage setup />} />
          <Route path="/games/four-shogi" element={<p>OAuth の復帰先</p>} />
        </Route>
      </Routes>
      <LocationProbe />
    </MemoryRouter>,
  );
}

test("マイページで本人だけのバッジの期限を守り、公開の明示操作と取得保留中の解除を扱う", async () => {
  const view = sessionPage("/account");
  respondSession(0, { ...firstUser, favoriteGames: ["reversi"] });
  await flush();
  const visibility = () =>
    requests.filter(({ url }) => url === "/api/account/supporter/badge-visibility");
  const initial = {
    intervalId: "10000000-0000-4000-8000-000000000010",
    revision: null,
    enabled: false,
    viewerRef,
    supporterBadgeMonths: 123,
    serverTimeMs: Date.now() - 3_600_000,
    badgeUntil: new Date(Date.now() - 3_600_000 + 1000).toISOString(),
  };
  visibility()[0]!.respond(initial);
  await flush();
  expect(
    view.querySelector('[aria-label="お気に入りゲーム"]')?.nextElementSibling?.textContent,
  ).toContain("連続123ヶ月");
  expect(view.textContent).toContain("ログインしていない人にも");
  expect(visibility()).toHaveLength(1);
  press(view, "公開する");
  const enabling = visibility().at(-1)!;
  expect(JSON.parse(String(enabling.init?.body))).toEqual({
    intervalId: initial.intervalId,
    revision: null,
    enabled: true,
    viewerRef,
    consentVersion: "2026-12-06",
  });
  enabling.respond({}, 200);
  await flush();
  const revision = "10000000-0000-4000-8000-000000000011";
  visibility()
    .at(-1)!
    .respond({ ...initial, revision, enabled: true });
  await flush();
  clock.advance(999);
  expect(view.textContent).toContain("連続123ヶ月");
  clock.advance(1);
  await flush();
  expect(view.textContent).not.toContain("連続123ヶ月");
  act(() => clock.advance(50_000));
  visibility()
    .at(-1)!
    .respond({
      ...initial,
      intervalId: null,
      revision,
      enabled: true,
      supporterBadgeMonths: null,
      badgeUntil: null,
    });
  await flush();
  press(view, "公開を解除する");
  const disabling = visibility().at(-1)!;
  expect(JSON.parse(String(disabling.init?.body))).toMatchObject({
    intervalId: null,
    revision,
    enabled: false,
  });
});

test.each([
  ["/supporter", "受付停止"],
  ["/supporter/", "試験対象外"],
] as const)("プロフィール未設定でも %s は %s の offer に従って閉鎖を表示する", async (path) => {
  const view = sessionPage(path);
  respondSession(0, { ...firstUser, profileCompleted: false });
  await flush();
  expect(view.querySelector("output")?.textContent).toBe(path);
  reads()[0]!.respond({ ...confirm, action: "closed", sale: "closed" });
  await flush();
  expect(view.textContent).toContain(`現在、${service}の申込みを受け付けていません。`);
  expect(view.textContent).not.toContain("設定を続ける");
});

test("初回設定を終え、同じセッションなら /supporter へ戻る", async () => {
  const view = sessionPage();
  respondSession(0, { ...firstUser, username: null, profileId: null, profileCompleted: false });
  await flush();
  expect(view.querySelector("output")?.textContent).toBe("/supporter");
  reads()[0]!.respond({ ...confirm, action: "finish_registration" });
  await flush();
  const setupLink = [...view.querySelectorAll<HTMLAnchorElement>('a[href="/account/setup"]')].find(
    (link) => link.textContent === "設定を続ける",
  );
  expect(setupLink).toBeDefined();
  click(setupLink!);
  await flush();
  expect(view.querySelector("output")?.textContent).toBe("/account/setup");
  expect(JSON.parse(sessionStorage.getItem(setupKey)!)).toEqual({
    viewerRef,
    startedAt: Date.now(),
  });
  enter(view.querySelector<HTMLInputElement>('input[name="username"]')!, firstUser.username!);
  act(() =>
    view
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
  requests
    .find(({ url, init }) => url === "/api/account/setup" && init.method === "POST")!
    .respond(firstUser);
  await flush();
  expect(sessions()).toHaveLength(2);
  respondSession(1, firstUser);
  await flush();
  const membership = requests.filter(({ url }) => url === "/api/account/supporter");
  expect(membership).toHaveLength(1);
  membership[0]!.respond({ viewerRef });
  await flush();
  expect(view.querySelector("output")?.textContent).toBe("/supporter");
  expect(sessionStorage.getItem(setupKey)).toBeNull();
});

test("設定復帰の照会中に同じ本人を再確認しても、次の照会で /supporter へ戻る", async () => {
  saveSupporterSetupReturn(viewerRef);
  const view = sessionPage("/account");
  respondSession(0, firstUser);
  await flush();
  const memberships = () => requests.filter(({ url }) => url === "/api/account/supporter");
  expect(memberships()).toHaveLength(1);
  expect(sessionStorage.getItem(setupKey)).not.toBeNull();
  focusAfterSessionInterval();
  expect(memberships()[0]!.init.signal?.aborted).toBe(true);
  memberships()[0]!.respond({ viewerRef: "ABCDEFGHIJKLMNOPQRSTUV" });
  respondSession(1, firstUser);
  await flush();
  expect(sessionStorage.getItem(setupKey)).not.toBeNull();
  expect(memberships()).toHaveLength(2);
  memberships()[1]!.respond({ viewerRef });
  await flush();
  expect(view.querySelector("output")?.textContent).toBe("/supporter");
  expect(sessionStorage.getItem(setupKey)).toBeNull();
});

async function openGuestMerge() {
  const view = sessionPage();
  respondSession(0, firstUser);
  await flush();
  reads()[0]!.respond({ ...confirm, action: "finish_registration" });
  await flush();
  const link = view.querySelector<HTMLAnchorElement>('a[href="/account?guestMerge=1"]');
  expect(link?.textContent).toBe("設定を続ける");
  click(link!);
  await flush();
  expect(view.querySelector("output")?.textContent).toBe("/account?guestMerge=1");
  const merge = () => requests.filter(({ url }) => url === "/api/account/guest-merge");
  merge()[0]!.respond({ pending: { guestName: "ゲストの名前" } });
  await flush();
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
  expect(dialog.textContent).toContain("ゲストの記録を引き継ぐ");
  return { view, merge, dialog };
}

test.each([
  ["同じセッションなら /supporter へ戻る", "matching", "/supporter"],
  ["セッションが変わった場合は安全のためマイページに留まる", "different", "/account"],
  ["資格 API を取得できない場合はマイページに留まる", "unavailable", "/account"],
  ["OAuth の復帰記録があればそちらを優先する", "oauth", "/games/four-shogi"],
] as const)("既存の本人への統合の後に %s", async (_label, outcome, destination) => {
  if (outcome === "oauth") saveRegistrationReturn({ path: "/games/four-shogi" }, true);
  const replace = spyOn(window.location, "replace").mockImplementation(() => {});
  try {
    const { merge, dialog } = await openGuestMerge();
    press(dialog, "引き継ぐ");
    merge()[1]!.respond({});
    await flush();
    expect(replace).toHaveBeenCalledWith("/account");
    expect(readRegistrationReturn()?.oauthStarted ?? false).toBe(outcome === "oauth");

    const returned = sessionPage("/account");
    respondSession(-1, firstUser, outcome === "different" ? "ABCDEFGHIJKLMNOPQRSTUV" : viewerRef);
    await flush();
    const memberships = requests.filter(({ url }) => url === "/api/account/supporter");
    expect(memberships).toHaveLength(outcome === "oauth" ? 0 : 1);
    if (outcome !== "oauth") {
      memberships[0]!.respond(
        { viewerRef: outcome === "different" ? "ABCDEFGHIJKLMNOPQRSTUV" : viewerRef },
        outcome === "unavailable" ? 503 : 200,
      );
      await flush();
    }
    expect(returned.querySelector("output")?.textContent).toBe(destination);
    expect(sessionStorage.getItem(setupKey)).toBeNull();
  } finally {
    replace.mockRestore();
  }
});

test("引き継ぎを辞退すると復帰記録が消え、OAuth の復帰記録があってもマイページに留まる", async () => {
  saveRegistrationReturn({ path: "/supporter" }, true);
  const { view, merge, dialog } = await openGuestMerge();
  press(dialog, "引き継がずにログインする");
  expect(merge()[1]!.init.method).toBe("DELETE");
  merge()[1]!.respond({});
  await flush();
  expect(sessionStorage.getItem(setupKey)).toBeNull();
  expect(readRegistrationReturn()).toBeNull();
  expect(view.querySelector("output")?.textContent).toBe("/account");
  expect(requests.filter(({ url }) => url === "/api/account/supporter")).toHaveLength(0);
});

test("有効なサポーター設定の記録があっても、辞退後は別機能の OAuth 復帰先へ戻る", async () => {
  saveRegistrationReturn({ path: "/games/four-shogi" }, true);
  const { view, merge, dialog } = await openGuestMerge();
  expect(sessionStorage.getItem(setupKey)).not.toBeNull();
  press(dialog, "引き継がずにログインする");
  merge()[1]!.respond({});
  await flush();
  expect(sessionStorage.getItem(setupKey)).toBeNull();
  expect(view.querySelector("output")?.textContent).toBe("/games/four-shogi");
  expect(requests.filter(({ url }) => url === "/api/account/supporter")).toHaveLength(0);
});

test.each(["期限切れ", "壊れた記録"])(
  "引き継ぎ辞退時に設定の記録が%sなら、別の機能の OAuth 復帰を行う",
  async (record) => {
    saveSupporterSetupReturn(viewerRef);
    if (record === "期限切れ") clock.advance(60 * 60 * 1000);
    else sessionStorage.setItem(setupKey, "{");
    saveRegistrationReturn({ path: "/games/four-shogi" }, true);
    const view = sessionPage("/account?guestMerge=1");
    respondSession(0, firstUser);
    await flush();
    const merge = requests.filter(({ url }) => url === "/api/account/guest-merge");
    merge[0]!.respond({ pending: { guestName: "ゲストの名前" } });
    await flush();
    press(document.querySelector<HTMLElement>('[role="dialog"]')!, "引き継がずにログインする");
    requests.filter(({ url }) => url === "/api/account/guest-merge")[1]!.respond({});
    await flush();
    expect(sessionStorage.getItem(setupKey)).toBeNull();
    expect(view.querySelector("output")?.textContent).toBe("/games/four-shogi");
  },
);

test("文書を開いた後に同じ本人を再確認しても最終確認と同意が残る", async () => {
  const view = sessionPage();
  respondSession(0, firstUser);
  await flush();
  reads()[0]!.respond({ ...confirm, transferConsent: transfer });
  await flush();
  press(view, "申込内容を確認する");
  for (const checkbox of checkboxes(view)) click(checkbox);
  focusAfterSessionInterval();
  respondSession(1, firstUser);
  await flush();
  expect(confirmationVisible(view)).toBe(true);
  expect(checkboxes(view).map(({ checked }) => checked)).toEqual([true, true]);
  expect(checkoutButton(view).disabled).toBe(false);
  expect(reads()).toHaveLength(1);
  expect(posts()).toHaveLength(0);
});

test.each([otherUser, null, firstUser])(
  "再確認中に届いた URL で遷移せず、確認後も自動送信しない %j",
  async (verifiedUser) => {
    const assign = spyOn(window.location, "assign").mockImplementation(() => {});
    try {
      const view = sessionPage();
      respondSession(0, firstUser);
      await flush();
      reads()[0]!.respond(confirm);
      await flush();
      press(view, "申込内容を確認する");
      click(checkboxes(view)[0]!);
      press(view, "Stripe で支払いへ進む");
      focusAfterSessionInterval();
      expect(sessions()).toHaveLength(2);
      posts()[0]!.respond({
        url: "https://checkout.stripe.com/c/pay/during-verification",
        viewerRef,
      });
      await flush();
      expect(assign).not.toHaveBeenCalled();
      expect(sessionStorage.getItem(storageKey)).toBeNull();
      respondSession(1, verifiedUser);
      await flush();
      expect(assign).not.toHaveBeenCalled();
      expect(sessionStorage.getItem(storageKey)).toBeNull();
      expect(confirmationVisible(view)).toBe(false);
      expect(posts()).toHaveLength(1);
      if (verifiedUser === firstUser) {
        press(view, "状態を確認");
        expect(reads()).toHaveLength(2);
      }
    } finally {
      assign.mockRestore();
    }
  },
);

test("遅着した本人確認と別セッションの offer では申込みを保留し、再確認後に案内する", async () => {
  const otherRef = "ABCDEFGHIJKLMNOPQRSTUV";
  const view = sessionPage();
  respondSession(0, firstUser);
  await flush();
  reads()[0]!.respond({ ...confirm, viewerRef: otherRef });
  await flush();
  expect(view.textContent).not.toContain("申込内容を確認する");
  expect(posts()).toHaveLength(0);
  expect(sessions()).toHaveLength(2);
  respondSession(1, otherUser, otherRef);
  await flush();
  reads()[1]!.respond({ ...confirm, viewerRef: otherRef });
  await flush();
  expect(view.textContent).toContain("申込内容を確認する");
});

test("設定の記録と資格の参照値が同じでも、本人確認が別のセッションなら戻らない", async () => {
  const otherRef = "ABCDEFGHIJKLMNOPQRSTUV";
  saveSupporterSetupReturn(viewerRef);
  const view = sessionPage("/account");
  respondSession(0, firstUser, otherRef);
  await flush();
  const memberships = () => requests.filter(({ url }) => url === "/api/account/supporter");
  memberships()[0]!.respond({ viewerRef });
  await flush();
  expect(view.querySelector("output")?.textContent).toBe("/account");
  respondSession(1, firstUser, otherRef);
  await flush();
  memberships()[1]!.respond({ viewerRef: otherRef });
  await flush();
  expect(view.querySelector("output")?.textContent).toBe("/account");
  expect(sessionStorage.getItem(setupKey)).toBeNull();
});
