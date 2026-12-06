import { publicLegalPages } from "@tetraboard/protocol/legal-pages";
import { legalDocuments, legalDocumentSignature, legalVersion } from "@tetraboard/protocol/privacy";
import { env } from "cloudflare:workers";
import { expect, test } from "vitest";
import { accountFixture, origin } from "./accountFixtures";
import { request } from "./privacyFixtures";
import { assetFixture, visitMetaTag } from "./publicAssetFixtures";
import { renderLegalDocumentHtml } from "../src/routes/legalHtml";

for (const game of [
  "four-reversi",
  "four-shogi",
  "reversi",
  "shogi",
  "gomoku",
  "four-gomoku",
] as const) {
  test(`${game}: 未確認・旧版は参加を拒否し、確認済みゲストの名前は保持する`, async () => {
    const body = JSON.stringify({
      game,
      name: "公開するゲスト名",
      quickPlay: false,
      ...(["four-reversi", "four-shogi", "four-gomoku"].includes(game) ? { mode: "singles" } : {}),
    });
    for (const version of [undefined, "old"]) {
      const response = await request("/rooms", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(version ? { "X-Legal-Consent": version } : {}),
        },
        body,
      });
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: "consent_required" });
    }
    const response = await request("/rooms", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Legal-Consent": legalVersion },
      body,
    });
    expect(response.status).toBe(201);
    const data = (await response.json()) as {
      room: { players: { name: string }[]; id: string };
      membership: { token: string };
    };
    expect(data.room.players[0].name).toBe("公開するゲスト名");
    expect(
      (
        await request(`/rooms/${data.room.id}/leave`, {
          method: "POST",
          headers: { Authorization: `Bearer ${data.membership.token}` },
        })
      ).status,
    ).toBe(204);
  });
}

test.each(publicLegalPages)(
  "$path は未認証で文書の初回HTMLとHEADを返す",
  async ({ kind, path }) => {
    const assets = assetFixture();
    const response = await assets.fetch(path, { headers: { "User-Agent": "Mozilla/5.0" } });
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("X-Robots-Tag")).toBe("noindex, follow");
    expect(response.headers.get("Set-Cookie")).toBeNull();
    const html = await response.text();
    const { title, sections } = legalDocuments[kind];
    expect(html).toContain(`<title>${title} | TetraBoard</title>`);
    const signature =
      kind === "privacy"
        ? "TetraBoard・運営：chaossi　文書版：2026-12-06-r2　改定日：2026-12-06"
        : legalDocumentSignature(kind);
    expect(html).toContain(`<h1>${title}</h1><p>${signature}</p>`);
    expect(html).toContain("TetraBoard プレミアムサポーター");
    expect(html.match(/<section>.*?<\/section>/g)).toEqual(
      sections.map(
        ([heading, body, link]) =>
          `<section><h2>${heading}</h2><p>${body}</p>${link ? `<p><a href="${link.href}">${link.label}</a></p>` : ""}</section>`,
      ),
    );
    const legalLinks = publicLegalPages.map(({ path, label }) => `<a href="${path}">${label}</a>`);
    expect(html).toContain(`<nav>${legalLinks.join(" ")} <a href="/">ロビーへ</a></nav>`);
    expect(html).toContain(
      '<p><a href="mailto:support@tetraboard.net">support@tetraboard.net</a></p><nav>',
    );
    expect(html).not.toContain(visitMetaTag);
    if (kind === "commerce") {
      const encodedSubject = html.match(
        /href="mailto:support@tetraboard\.net\?subject=((?:%[0-9A-F]{2})+)"/,
      )?.[1];
      expect(decodeURIComponent(encodedSubject ?? "")).toBe("特定商取引法に基づく表記の開示請求");
    }
    const head = await assets.fetch(path, { method: "HEAD" });
    expect(head.status).toBe(200);
    expect([...head.headers]).toEqual([...response.headers]);
    expect(head.body).toBeNull();
  },
);

test("法的ページの題名・署名行・本文・リンクの特殊文字をHTMLでエスケープする", () => {
  const html = renderLegalDocumentHtml(
    '<html><head><title>元の題名</title></head><body><div id="root"></div></body></html>',
    {
      title: '題名 & < "',
      sections: [['見出し & < "', '本文 & < "', { href: '/test?a=1&b=<"', label: 'リンク & < "' }]],
    },
    '署名行 & < "',
  );

  expect(html).toContain("<title>題名 &amp; &lt; &quot; | TetraBoard</title>");
  expect(html).toContain("<h1>題名 &amp; &lt; &quot;</h1><p>署名行 &amp; &lt; &quot;</p>");
  expect(html).toContain(
    "<section><h2>見出し &amp; &lt; &quot;</h2><p>本文 &amp; &lt; &quot;</p>" +
      '<p><a href="/test?a=1&amp;b=&lt;&quot;">リンク &amp; &lt; &quot;</a></p></section>',
  );
});

test("登録者の版別同意は本人とOriginを確認し、再確認まで参加を拒否する", async () => {
  const user = await accountFixture();
  const savedConsent = () =>
    env.APP_DB.prepare("SELECT version,accepted_at_ms FROM legal_consents WHERE account_id=?")
      .bind(user.id)
      .first();
  const before = await savedConsent();
  const existing = () => request("/account/legal", { headers: { Cookie: user.cookie } });
  expect(await (await existing()).json()).toEqual({ accepted: true, version: "2026-11-26" });
  expect(await savedConsent()).toEqual(before);
  await env.APP_DB.prepare("UPDATE legal_consents SET version='old' WHERE account_id=?")
    .bind(user.id)
    .run();
  expect(await (await existing()).json()).toEqual({ accepted: false, version: "2026-11-26" });
  expect(
    (
      await request("/account/legal", {
        method: "POST",
        headers: { ...user.headers, Origin: "https://other.test" },
        body: JSON.stringify({ version: legalVersion, accepted: true }),
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await request("/account/legal", {
        method: "POST",
        headers: user.headers,
        body: JSON.stringify({ version: "old", accepted: true }),
      })
    ).status,
  ).toBe(400);
  for (const consent of [
    { version: "2026-11-26", accepted: false },
    { version: legalDocuments.terms.revisedOn, accepted: true },
    { version: legalDocuments.privacy.version, accepted: true },
  ]) {
    const response = await request("/account/legal", {
      method: "POST",
      headers: user.headers,
      body: JSON.stringify(consent),
    });
    expect(response.status).toBe(400);
  }
  expect(
    (
      await request("/account/legal", {
        method: "POST",
        headers: user.headers,
        body: JSON.stringify({ version: "2026-11-26", accepted: true }),
      })
    ).status,
  ).toBe(200);
  expect(await savedConsent()).toMatchObject({ version: "2026-11-26" });
  expect(
    (
      await request("/auth/sign-in/social", {
        method: "POST",
        headers: { Origin: origin, "Content-Type": "application/json" },
        body: JSON.stringify({ provider: "google" }),
      })
    ).status,
  ).toBe(403);
});
