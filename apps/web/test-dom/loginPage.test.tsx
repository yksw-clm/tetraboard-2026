import { expect, spyOn, test } from "bun:test";
import { defaultGameId, gameCatalog } from "@tetraboard/protocol/games";
import { profile } from "../test/fixtures/account";
import { LoginPage } from "../src/features/account/AccountPages";
import { render, rerender, wrap, press, requests, flush } from "./harness";

test("ログインは両ゲームのバッジ例とメリットを表示し、Discord失敗でも操作を再開できる", async () => {
  const view = render(wrap(null, "/login")(<LoginPage />));
  const lobbyLink = [...view.querySelectorAll("main a")].find(
    (link) => link.textContent === "ロビーへ",
  );
  expect(lobbyLink?.getAttribute("href")).toBe(gameCatalog[defaultGameId].lobbyPath);
  expect(view.textContent).not.toContain("対局の楽しさを、自分のアカウントに。");
  const badges = [...view.querySelectorAll("li")].find(
    (item) => item.querySelector("strong")?.textContent === "バッジを集めよう",
  )!;
  expect(badges.textContent).toContain("シングルスの対人戦やレート戦");
  expect(badges.textContent).toContain("四人リバーシ");
  expect(badges.textContent).toContain("四人将棋");
  expect(badges.querySelectorAll("figure img")).toHaveLength(4);
  expect(view.textContent).toContain("登録せずに遊ぶこともできます。");
  const entry = requests.find((request) => request.url === "/api/analytics/registration")!;
  const context = JSON.parse(String(entry.init.body));
  expect(context).toEqual({ id: expect.any(String), entry: "login-page", game: null });
  entry.respond(null, 204);
  const buttons = [...view.querySelectorAll("button")].filter((button) =>
    button.textContent?.includes("で続ける"),
  );
  expect(buttons.map((button) => button.textContent)).toEqual([
    "Googleで続ける",
    "Discordで続ける",
  ]);
  expect(buttons[0]!.parentElement!.classList.contains("@min-[480px]:grid-cols-2")).toBe(true);
  expect(buttons.map((button) => button.querySelector("img")?.getAttribute("src"))).toEqual([
    "/assets/auth/google.png",
    "/assets/auth/discord.svg",
  ]);
  expect(buttons.every((button) => !button.disabled)).toBe(true);
  press(view, "Discordで続ける");
  const oauth = requests.find((request) => request.url === "/api/auth/sign-in/social")!;
  expect(JSON.parse(String(oauth.init.body))).toEqual({ provider: "discord", analytics: context });
  expect(buttons.every((button) => button.disabled)).toBe(true);
  oauth.respond({ message: "Discordログインは準備中です。" }, 503);
  await flush();
  expect(view.querySelector('[role="alert"]')!.textContent).toContain("準備中");
  expect(buttons.every((button) => !button.disabled)).toBe(true);
});

test("meta が X を含むと Google、X、Discord を縦に並べ、管理ログインは Google のまま", () => {
  const meta = document.createElement("meta");
  meta.name = "tetraboard-login-providers";
  meta.content = "google twitter discord";
  document.head.append(meta);
  try {
    const view = render(wrap(null, "/login")(<LoginPage />));
    const buttons = [...view.querySelectorAll("button")].filter((button) =>
      button.textContent?.includes("で続ける"),
    );
    expect(buttons.map((button) => button.textContent)).toEqual([
      "Googleで続ける",
      "Xで続ける",
      "Discordで続ける",
    ]);
    const grid = buttons[0]!.parentElement!;
    expect(grid.classList.contains("grid-cols-1")).toBe(true);
    expect([...grid.classList].filter((name) => name.includes("grid-cols"))).toEqual([
      "grid-cols-1",
    ]);
    expect(buttons[1]!.querySelector("img")?.getAttribute("src")).toBe("/assets/auth/x.svg");
    rerender(view, null);
    const admin = render(wrap(null, "/login?destination=admin")(<LoginPage />));
    expect(admin.textContent).toContain("Googleで続ける");
    expect(admin.textContent).not.toContain("Xで続ける");
    expect(admin.textContent).not.toContain("Discordで続ける");
  } finally {
    meta.remove();
  }
});

test("X から本人情報の取得エラーで戻ったタブで一度だけ X の案内を出す", async () => {
  const meta = document.createElement("meta");
  meta.name = "tetraboard-login-providers";
  meta.content = "google twitter discord";
  document.head.append(meta);
  const assign = spyOn(window.location, "assign").mockImplementation(() => {});
  try {
    const view = render(wrap(null, "/login")(<LoginPage />));
    press(view, "Xで続ける");
    const oauth = requests.find((request) => request.url === "/api/auth/sign-in/social")!;
    expect(JSON.parse(String(oauth.init.body)).provider).toBe("twitter");
    const url = "https://x.com/i/oauth2/authorize?state=fixture";
    oauth.respond({ url });
    await flush();
    expect(assign).toHaveBeenCalledWith(url);

    rerender(view, null);
    const entry = "/login?error=unable_to_get_user_info";
    const returned = render(wrap(null, entry)(<LoginPage />));
    expect(returned.querySelector('[role="alert"]')?.textContent).toContain(
      "Xから本人の情報を受け取れませんでした。",
    );
    rerender(returned, null);
    const unrelated = render(wrap(null, entry)(<LoginPage />));
    expect(unrelated.querySelector('[role="alert"]')?.textContent).toContain(
      "ログインを完了できませんでした。",
    );
  } finally {
    assign.mockRestore();
    meta.remove();
  }
});

test("OAuthエラーを日本語で説明し、管理画面向けにはGoogleだけを表示する", () => {
  for (const [error, message] of [
    ["email_not_found", "メールアドレスを取得できません"],
    ["account_not_linked", "最初に登録した方法"],
    ["state_mismatch", "このサイトのデータが消えたため"],
    ["invalid_code", "ログインを完了できませんでした。"],
  ] as const) {
    const view = render(wrap(null, `/login?error=${error}`)(<LoginPage />));
    expect(view.querySelector('[role="alert"]')!.textContent).toContain(message);
    expect(view.textContent).toContain("Googleで続ける");
    rerender(view, null);
  }
  const admin = render(wrap(null, "/login?destination=admin")(<LoginPage />));
  expect(admin.textContent).toContain("管理画面へログイン");
  expect(admin.textContent).toContain("Googleで続ける");
  expect(admin.textContent).not.toContain("Discordで続ける");
  expect(admin.textContent).not.toContain("バッジを集めよう");
  expect(admin.querySelectorAll("figure")).toHaveLength(0);
});

test("Google再認証が必要な登録セッションでも管理ログインのボタンを使える", async () => {
  const view = render(wrap(profile, "/login?destination=admin&reauth=google")(<LoginPage />));
  expect(view.textContent).toContain("Googleで続ける");
  expect(view.textContent).not.toContain("Discordで続ける");
  press(view, "Googleで続ける");
  const oauth = requests.find((request) => request.url === "/api/auth/sign-in/social")!;
  expect(JSON.parse(String(oauth.init.body))).toEqual({ provider: "google", destination: "admin" });
  oauth.respond({ message: "再試行してください。" }, 503);
  await flush();
  expect(view.querySelector('[role="alert"]')!.textContent).toContain("再試行してください");
});
