import { expect, test } from "bun:test";

test("掲示板の既定色はゲームテーマが上書きするすべての変数を戻す", async () => {
  const css = await Bun.file(new URL("../src/lib/styles/global.css", import.meta.url)).text();
  const properties = (block: string) =>
    Array.from(
      block.matchAll(/(--[\w-]+):\s*([^;]+);/g),
      ([, name, value]) => [name!, value!] as const,
    );

  const defaults = new Map(properties(css.match(/\.app-theme\s*\{([^}]+)\}/)![1]!));
  const games = new Set<string>();
  for (const [, theme, block] of css.matchAll(/\.game-theme-([\w-]+)\s*\{([^}]+)\}/g)) {
    for (const [name, value] of properties(block!)) {
      if (theme === "default") {
        expect(value).toBe(`theme(${name})`);
        defaults.set(name, value);
      } else games.add(name);
    }
  }
  expect(games.has("--color-brand")).toBe(true);
  expect([...games].filter((name) => !defaults.has(name))).toEqual([]);
});
