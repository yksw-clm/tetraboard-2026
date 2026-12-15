import { mkdir, readFile, writeFile, access, rm } from "node:fs/promises";
import type { Manifest } from "vite";
import { publicImageAssetFromManifest } from "./publicImageAssets";
import { lobbyBoardSourcesFromManifest } from "./lobbyBoardAssets";
import { helpScreenshotsFromManifest } from "./helpScreenshotAssets";
import { fourShogiRulesPath, gameCatalog, gameIds } from "@tetraboard/protocol/games";
import { howToPlayPath } from "@tetraboard/protocol/how-to-play-metadata";
import {
  renderFourShogiRules,
  renderGeneralLobby,
  renderHowToPlay,
  renderPublicLobby,
  renderNotFound,
  renderSitemap,
  robotsText,
} from "./renderPublicLobby";

const dist = new URL("../dist/", import.meta.url);
const template = await readFile(new URL("index.html", dist), "utf8");
const manifestPath = new URL(".vite/manifest.json", dist);
const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as Manifest;
const boardSources = lobbyBoardSourcesFromManifest(manifest);
for (const source of new Set(Object.values(boardSources)))
  await access(new URL(source.slice(1), dist));
// 元のVite出力を使い、ハッシュ付きのJS・CSS参照を保持する。
for (const match of template.matchAll(/(?:src|href)="(\/assets\/[^"?#]+)"/g))
  await access(new URL(match[1]!.slice(1), dist));
for (const game of gameIds) {
  const directory = new URL(`${gameCatalog[game].lobbyPath.slice(1)}/`, dist);
  await mkdir(directory, { recursive: true });
  await writeFile(
    new URL("index.html", directory),
    renderPublicLobby(template, game, boardSources),
  );
}
const rulesDirectory = new URL(`${fourShogiRulesPath.slice(1)}/`, dist);
await mkdir(rulesDirectory, { recursive: true });
const rulesAssetUrls = new Set<string>();
const rulesHtml = renderFourShogiRules(template, boardSources, (source) => {
  const url = publicImageAssetFromManifest(manifest, source);
  rulesAssetUrls.add(url);
  return url;
});
for (const url of rulesAssetUrls) await access(new URL(url.slice(1), dist));
await writeFile(new URL("index.html", rulesDirectory), rulesHtml);
const helpScreenshots = await helpScreenshotsFromManifest(manifest, dist);
const helpDirectory = new URL(`${howToPlayPath.slice(1)}/`, dist);
await mkdir(helpDirectory, { recursive: true });
await writeFile(
  new URL("index.html", helpDirectory),
  renderHowToPlay(template, boardSources, helpScreenshots),
);
await writeFile(new URL("404.html", dist), renderNotFound(template));
await writeFile(
  new URL("app.html", dist),
  template.replace("<head>", '<head><meta name="robots" content="noindex,follow" />'),
);
await writeFile(new URL("index.html", dist), renderGeneralLobby(template, boardSources));
await writeFile(new URL("robots.txt", dist), robotsText);
await writeFile(new URL("sitemap.xml", dist), renderSitemap());
// URLの解決にだけ使い、配信資産にはビルド情報を含めません。
await rm(manifestPath);
console.info(
  `Generated general lobby and ${gameIds.length} game lobbies, four-shogi rules, how-to-play, robots.txt, sitemap.xml and 404.html`,
);
