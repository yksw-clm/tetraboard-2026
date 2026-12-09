import { afterEach, expect, spyOn, test } from "bun:test";
import { createMemoryRouter, RouterProvider } from "react-router";
import { publicLegalPages } from "@tetraboard/protocol/legal-pages";
import { act, render, rerender, wrap, flush, requests, press, clock, renderHook } from "./harness";
import { SocialSignInButtons } from "../src/features/account/SocialSignInButtons";
import { RoomEntryDialog } from "../src/features/lobby/RoomEntryDialog";
import { LegalPage } from "../src/features/privacy/LegalPage";
import { DeletionPage } from "../src/features/privacy/DeletionPage";
import {
  legalAcknowledgement,
  legalDocuments,
  legalDocumentSignature,
  legalVersion,
  publicRecordNotice,
} from "@tetraboard/protocol/privacy";
import { RegistrationPrompt } from "../src/features/account/RegistrationPrompt";
import { useSocialSignIn } from "../src/features/account/useSocialSignIn";
import { RoomInvitationDialogs } from "../src/features/room/RoomInvitationDialogs";
import type { useRoomInvitation } from "../src/features/room/useRoomInvitation";
import { profile } from "../test/fixtures/account";

afterEach(() => {
  document.cookie =
    "tetraboard-2026.analytics=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT";
});
function toggle(input: HTMLInputElement) {
  act(() => input.click());
}
test("同意文言・認証ボタン・文書リンクを順に表示し、チェックなしのボタン操作で続ける", async () => {
  const providers: string[] = [];
  const view = render(
    wrap()(<SocialSignInButtons busy={false} onSignIn={(p) => providers.push(p)} />),
  );
  await flush();
  const node = view.firstElementChild!;
  expect(node.children[0]!.textContent).toBe(legalAcknowledgement);
  expect(node.children[1]!.querySelectorAll("button")).toHaveLength(2);
  expect(node.children[2]!.tagName).toBe("NAV");
  expect(view.querySelector('input[type="checkbox"]')).toBeNull();
  expect(
    [...node.children[2]!.querySelectorAll("a")].map((link) => link.getAttribute("href")),
  ).toEqual(["/terms", "/privacy"]);
  for (const a of view.querySelectorAll("a")) {
    expect(a.getAttribute("target")).toBe("_blank");
    expect(a.getAttribute("rel")).toContain("noopener");
  }
  press(view, "Googleで続ける");
  press(view, "Discordで続ける");
  expect(providers).toEqual(["google", "discord"]);
});

test("全6ゲーム・ゲストと登録者の参加ダイアログで公開説明と確認を表示する", async () => {
  for (const game of [
    "four-reversi",
    "four-shogi",
    "reversi",
    "shogi",
    "gomoku",
    "four-gomoku",
  ] as const) {
    for (const intent of ["create", "join"] as const)
      for (const user of [null, profile]) {
        let submitted = 0;
        const view = render(
          wrap(user)(
            <RoomEntryDialog
              game={game}
              intent={intent}
              name="ゲスト名"
              roomCode=""
              mode="singles"
              timeControl={{ mainTimeMs: 300000, byoyomiMs: 30000 }}
              busy={false}
              message={null}
              onNameChange={() => {}}
              onRoomCodeChange={() => {}}
              onModeChange={() => {}}
              onTimeControlChange={() => {}}
              onSubmit={() => submitted++}
              onClose={() => {}}
            />,
          ),
        );
        await flush();
        expect(document.body.textContent).toContain("対局の棋譜・結果は公開されます。");
        expect(document.body.textContent).not.toContain("ユーザー登録のご案内");
        expect(document.body.textContent).not.toContain("Googleで続ける");
        expect(document.querySelector('a[href="/privacy"]')).not.toBeNull();
        expect(document.querySelector('a[href="/terms"]')).not.toBeNull();
        expect(document.querySelector('input[type="checkbox"]')).toBeNull();
        expect(document.body.textContent).toContain(legalAcknowledgement);
        const form = document.querySelector("form")!;
        act(() => form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
        expect(submitted).toBe(1);
        rerender(view, null);
      }
  }
});

test.each([
  { status: "未認証", user: null },
  { status: "初回設定前", user: { ...profile, profileCompleted: false } },
])("$status で3つの法的ページを開き、全文と連絡先を読める", async ({ user }) => {
  const { router: appRouter } = await import("../src/app/router");
  const initialPath = "/commerce-disclosure";
  const router = createMemoryRouter(appRouter.routes, { initialEntries: [initialPath] });
  try {
    await router.navigate(initialPath);
    const view = render(<RouterProvider router={router} />);
    requests.find((request) => request.url === "/api/account/session")!.respond({ user });
    await flush();
    expect(router.state.location.pathname).toBe(initialPath);
    expect(view.querySelector("h1")?.textContent).toBe("特定商取引法に基づく表記");

    for (const { kind, path, label } of publicLegalPages) {
      await act(async () => router.navigate(path));
      expect(router.state.location.pathname).toBe(path);
      expect(view.querySelector("main h1")?.textContent).toBe(label);
      expect(view.querySelector("main h1 + p")?.textContent).toBe(
        kind === "privacy"
          ? "TetraBoard・運営：chaossi　文書版：2026-12-06-r2　改定日：2026-12-06"
          : legalDocumentSignature(kind),
      );
      expect(
        [...view.querySelectorAll("main section")].map((section) => {
          const link = section.querySelector("p + p a");
          return [
            section.querySelector("h2")?.textContent,
            section.querySelector("h2 + p")?.textContent,
            ...(link ? [{ href: link.getAttribute("href"), label: link.textContent }] : []),
          ];
        }),
      ).toEqual(legalDocuments[kind].sections.map((section) => [...section]));
      expect(view.querySelector('main a[href="mailto:support@tetraboard.net"]')).not.toBeNull();
      expect(
        [...view.querySelectorAll('main nav[aria-label="規約とプライバシー"] a')].map((link) => ({
          path: link.getAttribute("href"),
          label: link.textContent,
        })),
      ).toEqual(publicLegalPages.map(({ path, label }) => ({ path, label })));
      const lobbyLink = [...view.querySelectorAll<HTMLAnchorElement>("main a")].find(
        (link) => link.textContent === "ロビーへ",
      );
      expect(lobbyLink?.getAttribute("href")).toBe("/");
      if (user) {
        await act(async () => lobbyLink!.click());
        await flush();
        expect(router.state.location.pathname).toBe("/");
        expect(view.querySelector("main #game-list-title")?.textContent).toBe("ゲーム一覧");
      }
    }
    rerender(view, null);
  } finally {
    router.dispose();
  }
});

test("プライバシーポリシーと利用規約に掲示板の説明と現在版を表示する", async () => {
  for (const kind of ["privacy", "terms"] as const) {
    const view = render(wrap(null, `/${kind}`)(<LegalPage kind={kind} />));
    await flush();
    const headings = Array.from(view.querySelectorAll("section h2"));
    const board = headings.find((heading) => heading.textContent === "掲示板");
    const boardBody = board?.closest("section")?.querySelector("p")?.textContent;
    expect(boardBody).toContain("検索エンジン");
    expect(boardBody).toContain("期限を設けず");
    expect(view.textContent).toContain(legalDocumentSignature(kind));
    if (kind === "privacy")
      expect(headings.some((heading) => heading.textContent === "最終ログイン日時")).toBe(true);
    if (kind === "terms") {
      expect(boardBody).toContain(
        "通報は、名前設定済みのゲストと、ログイン・プロフィール設定を完了した登録者ができます。",
      );
      expect(boardBody).not.toContain("投稿・返信・いいね・通報は");
      const prohibited = headings.find((heading) => heading.textContent === "禁止行為");
      expect(prohibited?.closest("section")?.querySelector("p")?.textContent).toContain(
        "晒し・嫌がらせ",
      );
    }
    rerender(view, null);
  }
});

test("退会は確認なしに送信せず、受付・失敗・完了を区別して復帰できる", async () => {
  const view = render(wrap(profile)(<DeletionPage />));
  await flush();
  requests.find((r) => r.url.endsWith("/confirmation"))!.respond({ verified: true, seated: false });
  await flush();
  const button = [...view.querySelectorAll("button")].find(
    (b) => b.textContent === "アカウントを削除",
  )!;
  expect(button.disabled).toBe(true);
  const confirm = [...view.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].find((i) =>
    i.parentElement?.textContent?.includes("削除対象"),
  )!;
  toggle(confirm);
  press(view, "アカウントを削除");
  await flush();
  const submit = requests.find((r) => r.url.endsWith("/confirm"))!;
  expect(JSON.parse(String(submit.init.body))).toEqual({ confirm: true });
  submit.respond({ receipt: "test-receipt", status: "processing" }, 202);
  await flush();
  const check = requests.find((r) => r.url.endsWith("/status"))!;
  check.reject(new Error("一時障害"));
  await flush();
  expect(view.textContent).toContain("退会手続きは処理中です");
  expect(view.textContent).not.toContain("削除が完了");
  expect(view.textContent).toContain("一時障害");
  clock.advance(10000);
  await flush();
  requests
    .filter((r) => r.url.endsWith("/status"))
    .at(-1)!
    .respond({ status: "complete" });
  await flush();
  expect(view.textContent).toContain("削除が完了しました");
  expect(view.textContent).not.toContain("一時障害");
  clock.advance(10000);
  await flush();
  const reopened = requests.filter((r) => r.url.endsWith("/status")).at(-1)!;
  expect(JSON.parse(String(reopened.init.body))).toEqual({ receipt: "test-receipt" });
  reopened.respond({ status: "processing" });
  await flush();
  expect(view.querySelector('[role="status"]')?.textContent).toBe("退会手続きは処理中です。");
  clock.advance(10000);
  await flush();
  requests
    .filter((r) => r.url.endsWith("/status"))
    .at(-1)!
    .respond({ status: "complete" });
  await flush();
  expect(view.textContent).toContain("削除が完了しました");
  press(view, "確認を閉じる");
  expect(sessionStorage.getItem("tetraboard:deletion-receipt")).toBeNull();
});

test("在室中は削除操作を出さず退室後の再確認を案内する", async () => {
  const view = render(wrap(profile)(<DeletionPage />));
  await flush();
  requests.find((r) => r.url.endsWith("/confirmation"))!.respond({ verified: true, seated: true });
  await flush();
  expect(view.textContent).toContain("退室してから削除");
  expect(
    [...view.querySelectorAll("button")].some((b) => b.textContent === "アカウントを削除"),
  ).toBe(false);
});

test("別人での再認証は削除も再認証の開始も止め、手続き取消を提供する", async () => {
  const view = render(wrap(profile)(<DeletionPage />));
  await flush();
  requests
    .find((r) => r.url.endsWith("/confirmation"))!
    .respond({ verified: false, seated: false, changedAccount: true });
  await flush();
  expect(view.textContent).toContain("アカウントが削除対象と異なります");
  const button = [...view.querySelectorAll("button")].find(
    (b) => b.textContent === "登録した方法で再認証",
  )!;
  expect(button.disabled).toBe(true);
  press(view, "削除手続きをやめる");
  await flush();
  const cancel = requests.find((r) => r.url.endsWith("/cancel"))!;
  expect(cancel.init.method).toBe("POST");
  cancel.respond(null, 204);
  await flush();
  expect(requests.some((r) => r.url.endsWith("/confirm"))).toBe(false);
});

test("全6ゲームの結果登録案内も同じ同意文言・ボタン・リンク配置で操作できる", async () => {
  for (const game of [
    "four-reversi",
    "four-shogi",
    "reversi",
    "shogi",
    "gomoku",
    "four-gomoku",
  ] as const) {
    let provider = "";
    const view = render(
      wrap()(
        <RegistrationPrompt
          game={game}
          humanOnly={false}
          busy={false}
          onRegister={(p) => (provider = p)}
        />,
      ),
    );
    await flush();
    const google = [...view.querySelectorAll("button")].find((b) =>
      b.textContent!.includes("Googleで続ける"),
    )!;
    const group = google.parentElement!,
      notice = group.previousElementSibling!,
      links = group.nextElementSibling!;
    expect(notice.textContent).toBe(legalAcknowledgement);
    expect(links.querySelector('a[href="/terms"]')!.getAttribute("target")).toBe("_blank");
    expect(links.querySelector('a[href="/privacy"]')).not.toBeNull();
    expect(view.querySelector('input[type="checkbox"]')).toBeNull();
    press(view, "Googleで続ける");
    expect(provider).toBe("google");
    rerender(view, null);
  }
});

test("登録ボタンの操作で端末の同意保存に依存せず現在版をOAuthへ送る", async () => {
  localStorage.clear();
  const h = renderHook(useSocialSignIn, undefined, wrap());
  act(() => {
    void h.current.start("google");
  });
  await flush();
  const request = requests.find((r) => r.url === "/api/auth/sign-in/social")!;
  expect(new Headers(request.init.headers).get("X-Legal-Consent")).toBe(legalVersion);
  expect(localStorage.getItem("tetraboard:legal-version")).toBeNull();
  request.reject(new Error("開始のテスト"));
  await flush();
  h.unmount();
});

test("招待・観戦からのゲスト参加も説明を示し、同意チェックなしで参加する", async () => {
  let submitted = 0;
  const invitation = {
    dialog: "join",
    name: "ゲスト名",
    busy: false,
    message: null,
    unavailableReason: null,
    setName: () => {},
    close: () => {},
    submit: async () => {
      submitted++;
    },
  } as unknown as ReturnType<typeof useRoomInvitation>;
  const view = render(wrap()(<RoomInvitationDialogs invitation={invitation} roomId="12345" />));
  await flush();
  expect(document.body.textContent).toContain(publicRecordNotice);
  const form = document.querySelector("form")!;
  const footer = form.querySelector('button[type="submit"]')!;
  expect(form.textContent).toContain(legalAcknowledgement);
  expect(footer.parentElement!.previousElementSibling!.textContent).toBe(legalAcknowledgement);
  expect(form.lastElementChild!.querySelector('a[href="/privacy"]')!.getAttribute("target")).toBe(
    "_blank",
  );
  expect(form.querySelector('input[type="checkbox"]')).toBeNull();
  act(() => form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(submitted).toBe(1);
  rerender(view, null);
});

test.each([
  { provider: "discord", name: "Discord", endpoint: "https://discord.com/api/oauth2/authorize" },
  { provider: "twitter", name: "X", endpoint: "https://x.com/i/oauth2/authorize" },
])(
  "追加した $name の再認可が必要な退会では、専用のOAuthから復帰後に確認できる",
  async ({ provider, name, endpoint }) => {
    const go = spyOn(window.location, "assign").mockImplementation(() => {});
    try {
      const view = render(wrap(profile, "/account/deletion")(<DeletionPage />));
      const confirmation = () =>
        requests.filter((request) => request.url.endsWith("/confirmation")).at(-1)!;
      confirmation().respond({ verified: true, seated: false, additionalProvider: provider });
      await flush();

      expect(view.querySelector('input[type="checkbox"]')).toBeNull();
      press(view, `追加した${name}で再認可`);
      const request = requests.find((item) => item.url.endsWith("/reauth-provider"))!;
      expect(request.init.method).toBe("POST");
      const url = `${endpoint}?state=deletion.fixture`;
      request.respond({ url });
      await flush();
      expect(go).toHaveBeenCalledWith(url);
      expect(requests.some((item) => item.url.endsWith("/confirm"))).toBe(false);

      rerender(view, null);
      const returned = render(wrap(profile, "/account/deletion")(<DeletionPage />));
      confirmation().respond({ verified: true, seated: false });
      await flush();
      const checkbox = returned.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
      toggle(checkbox);
      press(returned, "アカウントを削除");
      const submitted = requests.find((item) => item.url.endsWith("/confirm"))!;
      expect(JSON.parse(String(submitted.init.body))).toEqual({ confirm: true });
    } finally {
      go.mockRestore();
    }
  },
);

test("追加側の認可を取り消して戻ったら、再認可と削除手続きの中止を選べる", async () => {
  const view = render(
    wrap(profile, "/account/deletion?providerReauth=cancelled")(<DeletionPage />),
  );
  requests
    .find((item) => item.url.endsWith("/confirmation"))!
    .respond({
      verified: true,
      seated: false,
      additionalProvider: "google",
    });
  await flush();

  expect(view.querySelector('[role="alert"]')?.textContent).toContain("認可を中止しました");
  expect(view.textContent).toContain("追加したGoogleで再認可");
  expect(view.querySelector('input[type="checkbox"]')).toBeNull();
  press(view, "削除手続きをやめる");
  const cancel = requests.find((item) => item.url.endsWith("/cancel"))!;
  expect(cancel.init.method).toBe("POST");
  cancel.respond(null, 204);
  await flush();
  expect(requests.some((item) => item.url.endsWith("/confirm"))).toBe(false);
});

test("削除確認を押した時に追加側の資格が失効したら、画面を再確認して再認可へ進める", async () => {
  const view = render(wrap(profile, "/account/deletion")(<DeletionPage />));
  requests.find((r) => r.url.endsWith("/confirmation"))!.respond({ verified: true, seated: false });
  await flush();
  toggle(view.querySelector<HTMLInputElement>('input[type="checkbox"]')!);
  press(view, "アカウントを削除");
  requests
    .find((r) => r.url.endsWith("/confirm"))!
    .respond(
      {
        code: "additional_reauth_required",
        provider: "google",
        message: "追加したログイン方法で再認可してください。",
      },
      409,
    );
  await flush();
  requests
    .filter((r) => r.url.endsWith("/confirmation"))
    .at(-1)!
    .respond({
      verified: true,
      seated: false,
      additionalProvider: "google",
    });
  await flush();

  expect(view.querySelector('input[type="checkbox"]')).toBeNull();
  expect(view.textContent).toContain("追加したGoogleで再認可");
  expect(view.textContent).not.toContain("削除を受け付けました");
});
