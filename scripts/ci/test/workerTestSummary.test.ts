import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { readWorkerTestReports, summarizeWorkerTests } from "../workerTestSummary";

let dir: string;
let paths: string[];
const files = ["apps/worker/test/a.test.ts", "apps/worker/test/b.test.ts"];

beforeEach(() => {
  dir = mkdtempSync(resolve(tmpdir(), "worker-summary-"));
  paths = [resolve(dir, "1.json"), resolve(dir, "2.json")];
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function writeReport(index: number, names: string[], overrides = {}) {
  writeFileSync(
    paths[index],
    JSON.stringify({
      success: true,
      numTotalTests: 1,
      numFailedTests: 0,
      numFailedTestSuites: 0,
      testResults: names.map((name) => ({ name: resolve(dir, name) })),
      ...overrides,
    }),
  );
}
function summarize(expected = files) {
  return summarizeWorkerTests(readWorkerTestReports(paths), expected, dir);
}

test("全ファイルがそろうと成功する", () => {
  writeReport(0, [files[0]]);
  writeReport(1, [files[1]]);
  expect(summarize()).toMatchObject({ success: true, summary: "Worker: 2 ファイル、2 件" });
});
test("JSON がないと失敗する", () => {
  writeReport(0, [files[0]]);
  const result = summarize();
  expect(result.success).toBe(false);
  expect(result.problems.join()).toContain("JSON を読めません");
});
test("テストが 0 件だと失敗する", () => {
  writeReport(0, [files[0]], { numTotalTests: 0 });
  writeReport(1, [files[1]], { numTotalTests: 0 });
  const result = summarize();
  expect(result.success).toBe(false);
  expect(result.problems.join()).toContain("0 件");
});
test("片方の shard にファイルがないと失敗する", () => {
  writeReport(0, [files[0]]);
  writeReport(1, []);
  const result = summarize();
  expect(result.success).toBe(false);
  expect(result.problems.join()).toContain(`不足: 1 ファイル\n${files[1]}`);
});
test("どの shard にもない期待ファイルがあると失敗する", () => {
  const missing = "apps/worker/test/c.test.ts";
  writeReport(0, [files[0]]);
  writeReport(1, [files[1]]);
  const result = summarize([...files, missing]);
  expect(result.success).toBe(false);
  expect(result.problems.join()).toContain(`不足: 1 ファイル\n${missing}`);
});
test("失敗したスイートがあると失敗する", () => {
  writeReport(0, [files[0]]);
  writeReport(1, [files[1]], { numFailedTestSuites: 1 });
  const result = summarize();
  expect(result.success).toBe(false);
  expect(result.problems.join()).toContain("suites=1");
});
test("重複と余分なファイルがあると失敗する", () => {
  writeReport(0, [files[0]]);
  writeReport(1, [files[0], files[1], "apps/worker/test/extra.test.ts"]);
  const result = summarize();
  expect(result.success).toBe(false);
  expect(result.problems.join()).toContain(`重複: 1 ファイル\n${files[0]} (2回)`);
  expect(result.problems.join()).toContain("余分: 1 ファイル");
});
test("不正な JSON は失敗する", () => {
  writeReport(0, [files[0]]);
  writeFileSync(paths[1], "{");
  const result = summarize();
  expect(result.success).toBe(false);
  expect(result.problems.join()).toContain("不正な JSON");
});
