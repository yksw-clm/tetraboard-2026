import { expect, test } from "bun:test";

const brandAsset = (name: string) =>
  Bun.file(new URL(`../public/assets/brand/${name}.svg`, import.meta.url));

test("ロゴのSVGは許可された図形だけで描き、各ファイルを4KB以内に収める", async () => {
  const names = ["tetraboard-mark", "tetraboard-wordmark-tetra", "tetraboard-wordmark-board"];
  const viewBoxes = [];
  for (const name of names) {
    const file = brandAsset(name);
    const svg = await file.text();
    expect(file.size).toBeLessThanOrEqual(4096);
    expect(svg).not.toMatch(/\b(?:href|style|on\w+)\s*=|currentColor|url\((?!#)/i);
    for (const [, tag] of svg.matchAll(/<\/?([a-zA-Z][\w:-]*)/g)) {
      expect([
        "svg",
        "defs",
        "g",
        "path",
        "rect",
        "ellipse",
        "linearGradient",
        "radialGradient",
        "stop",
      ]).toContain(tag);
    }
    viewBoxes.push(svg.match(/\bviewBox="([^"]+)"/)?.[1]);
  }
  expect(viewBoxes[0]).toBe("0 0 256 256");
  expect(viewBoxes[1]).toBeDefined();
  expect(viewBoxes[1]).toBe(viewBoxes[2]);
});

test("ワードマークのマスクは対応するSVGを参照する", async () => {
  const css = await Bun.file(new URL("../src/shared/theme.css", import.meta.url)).text();
  for (const layer of ["tetra", "board"]) {
    expect(css).toContain(
      `.brand-wordmark-${layer} {\n    mask-image: url("/assets/brand/tetraboard-wordmark-${layer}.svg");`,
    );
  }
});
