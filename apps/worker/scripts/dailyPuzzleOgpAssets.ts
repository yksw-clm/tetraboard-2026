// mise exec -- bun run apps/worker/scripts/dailyPuzzleOgpAssets.ts
// Requires the locally installed Google Chrome and Hiragino Sans.
import playwright from "../../web/node_modules/@playwright/test";
const { chromium } = playwright;
import { layout as l, pieceNames, glyphs } from "../src/dailyPuzzleOgp/layout";
import { resolve } from "node:path";
import { mkdir, readFile } from "node:fs/promises";

const out = resolve("apps/web/public/assets/ogp/daily");
await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--allow-file-access-from-files"],
});
const page = await browser.newPage({
  viewport: { width: l.width, height: l.height },
  deviceScaleFactor: 1,
});
const style = `*{box-sizing:border-box}body{margin:0;font-family:'Hiragino Sans',sans-serif}`;
await page.setContent(
  `<style>${style}body{background:#fff8e9;color:#332b22}.logo{position:absolute;left:65px;top:48px;font-size:37px;font-weight:800}.title{position:absolute;left:65px;top:174px;font-size:64px;font-weight:800}.small{position:absolute;left:65px;top:405px;font-size:20px;line-height:2}.domain{position:absolute;left:65px;bottom:39px;font-size:24px;font-weight:700}.board{position:absolute;left:${l.boardX}px;top:${l.boardY}px;width:${l.cell * 9}px;height:${l.cell * 9}px;background-color:#e3b971;background-image:linear-gradient(to right,#795636 1px,transparent 1px),linear-gradient(to bottom,#795636 1px,transparent 1px);background-size:${l.cell}px ${l.cell}px;border:1px solid #795636;box-shadow:0 5px 12px #8d704d66}.hand{position:absolute;left:${l.handLabelX}px;top:${l.handLabelY}px;color:#684f38;font-size:16px;line-height:${l.handLabelHeight}px}</style><div class=logo>TetraBoard</div><div class=title>今日のパズル</div><div class=small>将棋・四人将棋・リバーシ・五目並べ<br>登録なしで解けます</div><div class=domain>tetraboard.net</div><div class=board></div><div class=hand>持ち駒</div>`,
);
await page.screenshot({ path: `${out}/base.png` });
async function glyphSheet(width: number, height: number, font: number, name: string) {
  await page.setViewportSize({ width: width * glyphs.length, height });
  await page.setContent(
    `<style>${style}body{display:flex;color:#332b22;font-size:${font}px;font-weight:800;line-height:${height}px}span{width:${width}px;text-align:center;flex:none}</style>${[...glyphs].map((c) => `<span>${c}</span>`).join("")}`,
  );
  await page.screenshot({ path: `${out}/${name}.png`, omitBackground: true });
}
await glyphSheet(l.numberWidth, l.numberHeight, 60, "numbers");
await glyphSheet(l.smallWidth, l.smallHeight, 22, "small-numbers");
await page.setViewportSize({ width: l.cell * pieceNames.length, height: l.cell * 2 });
const images = await Promise.all(
  ["black", "white"].flatMap((side) =>
    pieceNames.map(async (name) => {
      const filename = side === "white" && name === "king2" ? "king" : name;
      const data = await readFile(
        resolve(`packages/shogi-ui/assets/sets/futamoji/${side}_${filename}.png`),
      );
      return `<img src="data:image/png;base64,${data.toString("base64")}">`;
    }),
  ),
);
await page.setContent(
  `<style>${style}body{display:grid;grid-template-columns:repeat(${pieceNames.length},${l.cell}px)}img{width:${l.cell}px;height:${l.cell}px;object-fit:contain}</style>${images.join("")}`,
);
await page.screenshot({ path: `${out}/pieces.png`, omitBackground: true });
await browser.close();
