import { expect, test } from "bun:test";
import { publicLegalPages } from "../src/legalPages";
import { legalDocuments, legalDocumentSignature, legalVersion } from "../src/privacy";

test("公開文書の改定日と同意版を区別し、2文書の署名行と公開経路を定める", () => {
  expect(legalVersion).toBe("2026-11-26");
  expect(publicLegalPages.map(({ path, label }) => [path, label])).toEqual([
    ["/terms", "利用規約"],
    ["/privacy", "プライバシーポリシー"],
  ]);
  expect(legalDocumentSignature("terms")).toBe(
    "TetraBoard・運営：chaossi　文書版・改定日：2026-11-26",
  );
  expect(legalDocumentSignature("privacy")).toBe(
    "TetraBoard・運営：chaossi　文書版・改定日：2026-12-09",
  );
});

test.each([...publicLegalPages])("$label の凍結版は Premium と決済の説明を含まない", ({ kind }) => {
  const { title, sections } = legalDocuments[kind];
  const text = [
    title,
    ...sections.flatMap(([heading, body, link]) => [heading, body, link?.label, link?.href]),
  ].join("\n");
  for (const forbidden of [
    "サポーター",
    "Premium",
    "Stripe",
    "決済",
    "金色の枠",
    "ヘッダー画像",
    "特定商取引法",
    "この版の適用時期",
    "［",
    "TODO",
  ]) {
    expect(text).not.toContain(forbidden);
  }
});

test("プライバシーポリシーの凍結版は X でのログインを説明する", () => {
  const text = legalDocuments.privacy.sections.map(([, body]) => body).join("\n");
  expect(text).toContain("XのユーザーIDとOAuthアクセストークンを取得します");
  expect(text).toContain("Google・X・Discordでログインに成功し");
  expect(text).toContain("X Corp.へ認可コードやアクセストークンを送信します");
  expect(text).toContain("連携したGoogle・X・Discordには、アクセストークンの取り消しを依頼します");
});
