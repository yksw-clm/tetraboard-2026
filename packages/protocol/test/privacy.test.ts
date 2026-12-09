import { expect, test } from "bun:test";
import { publicLegalPages } from "../src/legalPages";
import { legalDocuments, legalDocumentSignature, legalVersion } from "../src/privacy";

test("公開文書の改定日と同意版を区別し、3文書の署名行と公開経路を定める", () => {
  expect(legalVersion).toBe("2026-11-26");
  expect(publicLegalPages.map(({ path, label }) => [path, label])).toEqual([
    ["/terms", "利用規約"],
    ["/privacy", "プライバシーポリシー"],
    ["/commerce-disclosure", "特定商取引法に基づく表記"],
  ]);
  expect(legalDocumentSignature("terms")).toBe(
    "TetraBoard・運営：chaossi　文書版・改定日：2026-12-11",
  );
  expect(legalDocumentSignature("privacy")).toBe(
    "TetraBoard・運営：chaossi　文書版・改定日：2026-12-11",
  );
  expect(legalDocumentSignature("commerce")).toBe("TetraBoard　文書版・改定日：2026-12-11");
});

test.each([...publicLegalPages])("$label の掲載文に仮記載や未確認の情報を含めない", ({ kind }) => {
  const { title, sections } = legalDocuments[kind];
  const text = [
    title,
    ...sections.flatMap(([heading, body, link]) => [heading, body, link?.label, link?.href]),
  ].join("\n");
  expect(text).toContain("TetraBoard プレミアムサポーター");
  expect(text).not.toContain("TetraBoard サポーター");
  for (const forbidden of ["［", "]", "TODO", "運営統括責任者", "税込", "消費税"]) {
    expect(text).not.toContain(forbidden);
  }
  if (kind === "commerce") {
    expect(text).not.toContain("初回分はお申し込みのときに");
    expect(text).toContain("クレジットカード（Visa、Mastercard、JCB）");
  }
  // 本番 Dashboard で有効と確かめていないブランドは載せない。
  for (const unconfirmed of ["American Express", "Diners", "Discover"]) {
    expect(text).not.toContain(unconfirmed);
  }
});
