import { expect, test } from "bun:test";
import { practiceWorkerChunks } from "../build/practiceWorkerChunks.ts";

const gomokuWorker = "/apps/web-svelte/src/lib/practice/gomokuCpuWorker.ts";
const reversiCpu = "/packages/reversi/src/cpu.ts";

function checkBundle(entry: string, modules: Record<string, { code: string }>) {
  const { generateBundle } = practiceWorkerChunks();
  if (typeof generateBundle !== "function") throw new Error("generateBundle がありません。");
  const bundle = {
    "entry.js": { type: "chunk", isEntry: true, facadeModuleId: entry, modules: {} },
    "cpu.js": { type: "chunk", isEntry: false, modules },
  };
  const context = {
    info() {},
    error(message: string) {
      throw new Error(message);
    },
  };
  Reflect.apply(generateBundle, context, [{}, bundle, false]);
}

test("五目並べの Worker の別 chunk にリバーシの実装が混ざるとエラーにする", () => {
  expect(() => checkBundle(gomokuWorker, { [reversiCpu]: { code: "chooseAction();" } })).toThrow(
    `gomoku practice CPU Worker loads ${reversiCpu}`,
  );
});

test("五目並べの Worker に五目並べの実装だけがあれば通る", () => {
  checkBundle(gomokuWorker, { "/packages/gomoku/src/cpu.ts": { code: "chooseAction();" } });
});

test("削除後に region だけ残った他ゲームのモジュールは無視する", () => {
  checkBundle(gomokuWorker, {
    [reversiCpu]: { code: `//#region ${reversiCpu}\n\n//#endregion\n` },
  });
});

test("練習対局の Worker が入口でなければゲームが混ざっていても通る", () => {
  checkBundle("/apps/web-svelte/src/lib/practice/gomokuCpuClient.ts", {
    "/packages/gomoku/src/cpu.ts": { code: "gomoku();" },
    [reversiCpu]: { code: "reversi();" },
  });
});

test("リバーシの Worker に五目並べの実装が混ざるとエラーにする", () => {
  const entry = "/apps/web-svelte/src/lib/practice/reversiCpuWorker.ts";
  const cpu = "/packages/gomoku/src/cpu.ts";
  expect(() => checkBundle(entry, { [cpu]: { code: "chooseAction();" } })).toThrow(
    `reversi practice CPU Worker loads ${cpu}`,
  );
});

for (const [worker, game] of [
  ["shogi", "shogi"],
  ["fourGomoku", "four-gomoku"],
  ["fourReversi", "four-reversi"],
] as const) {
  test(game + " の Worker に他ゲームの実装が混ざるとエラーにする", () => {
    const entry = "/apps/web-svelte/src/lib/practice/" + worker + "CpuWorker.ts";
    checkBundle(entry, { [`/packages/${game}/src/cpu.ts`]: { code: "chooseAction();" } });
    expect(() => checkBundle(entry, { [reversiCpu]: { code: "chooseAction();" } })).toThrow(
      `${game} practice CPU Worker loads ${reversiCpu}`,
    );
  });
}
