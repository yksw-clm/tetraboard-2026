import { expect, test } from "bun:test";
import { validateDeploymentTournamentListHtml } from "../../deploymentTournamentListHtml";

const heading = "<h1>大会一覧</h1>";
const worker = '<meta name="robots" content="index,follow">';
const svelte = '<meta name="robots" content="noindex,follow"/>';

test("Worker と SvelteKit の大会一覧をそれぞれの検索設定で受け付ける", () => {
  validateDeploymentTournamentListHtml(worker + heading, { indexable: true });
  validateDeploymentTournamentListHtml(svelte + heading, { indexable: false });
});

test("属性の順序や空白、見出し内のタグに依存しない", () => {
  validateDeploymentTournamentListHtml(
    `<meta content = "noindex,follow"
      name="robots" /><h1 class="title"> 大会<span>一覧</span> </h1>`,
    { indexable: false },
  );
});

test("index と noindex の取り違えを両方向で検出する", () => {
  expect(() =>
    validateDeploymentTournamentListHtml(worker + heading, { indexable: false }),
  ).toThrow("robots");
  expect(() => validateDeploymentTournamentListHtml(svelte + heading, { indexable: true })).toThrow(
    "robots",
  );
});

test("大会一覧の h1 が必要", () => {
  for (const body of ["", "<h2>大会一覧</h2>", "<h1>大会一覧ページ</h1>"]) {
    expect(() => validateDeploymentTournamentListHtml(worker + body, { indexable: true })).toThrow(
      "heading",
    );
  }
});

test("別の meta の content は robots の代わりにならない", () => {
  const other = '<meta name="description" content="index,follow">';
  for (const meta of [other, svelte + other]) {
    expect(() => validateDeploymentTournamentListHtml(meta + heading, { indexable: true })).toThrow(
      "robots",
    );
  }
});
