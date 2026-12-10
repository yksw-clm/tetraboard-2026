import { readFileSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { root } from "./repository";
import { workerTestPattern } from "./workerGroups";

interface ReportInput {
  path: string;
  content: string | null;
}

export function summarizeWorkerTests(
  reports: ReportInput[],
  expected: string[],
  repositoryRoot: string,
) {
  const problems: string[] = [];
  const counts = new Map<string, number>();
  let total = 0;
  for (const report of reports) {
    if (report.content === null) {
      problems.push(`JSON を読めません: ${report.path}`);
      continue;
    }
    let data: any;
    try {
      data = JSON.parse(report.content);
    } catch {
      problems.push(`不正な JSON: ${report.path}`);
      continue;
    }
    if (
      !data ||
      typeof data !== "object" ||
      !Number.isSafeInteger(data.numTotalTests) ||
      data.numTotalTests < 0 ||
      !Number.isSafeInteger(data.numFailedTests) ||
      data.numFailedTests < 0 ||
      !Number.isSafeInteger(data.numFailedTestSuites) ||
      data.numFailedTestSuites < 0 ||
      typeof data.success !== "boolean" ||
      !Array.isArray(data.testResults) ||
      !data.testResults.every(
        (result: unknown) =>
          result !== null &&
          typeof result === "object" &&
          typeof (result as { name?: unknown }).name === "string",
      )
    ) {
      problems.push(`JSON の項目が不正です: ${report.path}`);
      continue;
    }
    if (!data.success || data.numFailedTests !== 0 || data.numFailedTestSuites !== 0)
      problems.push(
        `テスト失敗: ${report.path} (success=${data.success}, tests=${data.numFailedTests}, suites=${data.numFailedTestSuites})`,
      );
    total += data.numTotalTests;
    for (const result of data.testResults) {
      const file = relative(
        repositoryRoot,
        isAbsolute(result.name) ? result.name : resolve(repositoryRoot, "apps/worker", result.name),
      );
      counts.set(file, (counts.get(file) ?? 0) + 1);
    }
  }
  if (total < 1) problems.push("Worker のテストが 0 件です");
  const expectedSet = new Set(expected);
  const missing = [...expectedSet].filter((file) => !counts.has(file)).sort();
  const duplicate = [...counts]
    .filter(([, count]) => count > 1)
    .map(([file, count]) => `${file} (${count}回)`)
    .sort();
  const extra = [...counts.keys()].filter((file) => !expectedSet.has(file)).sort();
  for (const [label, files] of [
    ["不足", missing],
    ["重複", duplicate],
    ["余分", extra],
  ] as const)
    if (files.length) problems.push(`${label}: ${files.length} ファイル\n${files.join("\n")}`);
  return {
    success: problems.length === 0,
    problems,
    summary: `Worker: ${counts.size} ファイル、${total} 件`,
  };
}

export function readWorkerTestReports(paths: string[]): ReportInput[] {
  return paths.map((path) => {
    try {
      return { path, content: readFileSync(path, "utf8") };
    } catch {
      return { path, content: null };
    }
  });
}

export async function verifyWorkerTestSummary(paths: string[]): Promise<void> {
  const reports = readWorkerTestReports(paths);
  const workerRoot = resolve(root, "apps/worker");
  const expected = [
    ...new Bun.Glob(workerTestPattern).scanSync({ cwd: workerRoot, onlyFiles: true }),
  ].map((file) => relative(root, resolve(workerRoot, file)));
  const result = summarizeWorkerTests(reports, expected, root);
  if (!result.success) throw new Error([result.summary, ...result.problems].join("\n"));
  console.log(result.summary);
}
