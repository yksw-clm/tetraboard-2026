import { fourShogiRulesMetadata } from "@tetraboard/protocol/four-shogi-rules-metadata";
import { expect, test } from "bun:test";
import { copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Manifest } from "vite";
import { fourShogiRulesPath, gameCatalog, gameIds } from "@tetraboard/protocol/games";
import { lobbyMetadata } from "@tetraboard/protocol/lobby-metadata";
import { lobbyBoardSources, resolveRulesDiagramAsset } from "./fixtures/lobbyBoardSources";
import { expectPublicPageSocialTags } from "./fixtures/publicPageSocialTags";
import { expectPublicLegalLinks } from "./fixtures/publicPageLegalLinks";
import { expectPublicPageStructuredData, readJsonLd } from "./fixtures/publicPageStructuredData";
import { lobbyBoardSourcesFromManifest } from "../build/lobbyBoardAssets";
import { helpScreenshotsFromManifest } from "../build/helpScreenshotAssets";
import { helpScreenshots } from "../src/features/help/helpScreenshots";
import { validateDeploymentLobbyHtml } from "../../../scripts/deploymentLobbyHtml";
import {
  renderPublicLobby,
  renderFourShogiRules,
  renderHowToPlay,
  renderGeneralLobby,
  renderNotFound,
  renderSitemap,
  robotsText,
  escapeHtml,
} from "../build/renderPublicLobby";

const template =
  '<!doctype html><html lang="ja"><head><title>TetraBoard</title><meta property="og:site_name" content="TetraBoard" /><script src="/assets/app-123.js"></script><link rel="stylesheet" href="/assets/app-123.css"></head><body><div id="root"></div></body></html>';

test("トップ・6ロビー・四人将棋のルールのheadに構造化データを1件ずつ出力する", () => {
  const lobbies = Object.fromEntries(
    gameIds.map((game) => [game, renderPublicLobby(template, game, lobbyBoardSources)]),
  ) as Record<(typeof gameIds)[number], string>;
  expectPublicPageStructuredData(
    "https://tetraboard.net",
    renderGeneralLobby(template, lobbyBoardSources),
    lobbies,
    renderFourShogiRules(template, lobbyBoardSources, resolveRulesDiagramAsset),
  );
});

test.each([...gameIds])("公開後のHTML検証は%sの生成済みナビゲーションを受け付ける", (game) => {
  const html = renderPublicLobby(template, game, lobbyBoardSources);
  if (game === "reversi")
    expect(html).toContain("Google、XまたはDiscordと連携した登録者向けの対局です。");
  expectPublicLegalLinks(html);
  expect(() =>
    validateDeploymentLobbyHtml(html, game, {
      publicOrigin: "https://tetraboard.net",
      searchIndexable: true,
    }),
  ).not.toThrow();
  expectPublicPageSocialTags(
    html,
    lobbyMetadata[game],
    `https://tetraboard.net${gameCatalog[game].lobbyPath}`,
    game,
  );
});

test.each(["/", "/posts", "/games/gomoku"])(
  "公開後のHTML検証はナビ内の%sリンク欠落を本文のリンクで代用しない",
  (path) => {
    const html = renderPublicLobby(template, "gomoku", lobbyBoardSources);
    const navigation = html.match(
      /<nav\b[^>]*aria-label="メインナビゲーション"[^>]*>[\s\S]*?<\/nav>/,
    )![0];
    const incomplete = html.replace(navigation, navigation.replace(`href="${path}"`, ""));
    expect(incomplete).toContain("data-startup-reload");
    expect(incomplete).toContain('href="/games/gomoku"');
    expect(() =>
      validateDeploymentLobbyHtml(incomplete, "gomoku", {
        publicOrigin: "https://tetraboard.net",
        searchIndexable: true,
      }),
    ).toThrow(`Missing lobby navigation: href="${path}"`);
  },
);

test("公開後のHTML検証はメインナビ全体の欠落を拒否する", () => {
  const html = renderPublicLobby(template, "gomoku", lobbyBoardSources).replace(
    /<nav\b[^>]*aria-label="メインナビゲーション"[^>]*>[\s\S]*?<\/nav>/,
    "",
  );
  expect(() =>
    validateDeploymentLobbyHtml(html, "gomoku", {
      publicOrigin: "https://tetraboard.net",
      searchIndexable: true,
    }),
  ).toThrow("Missing lobby navigation");
});

test.each([
  `<title>${lobbyMetadata.gomoku.title}</title>`,
  'href="https://tetraboard.net/games/gomoku"',
  'content="index,follow"',
  'name="description"',
  'data-public-lobby="gomoku"',
  lobbyMetadata.gomoku.overview,
])("公開後のHTML検証は既存のメタ情報・本文の欠落を拒否する: %s", (expected) => {
  const html = renderPublicLobby(template, "gomoku", lobbyBoardSources).replace(expected, "");
  expect(() =>
    validateDeploymentLobbyHtml(html, "gomoku", {
      publicOrigin: "https://tetraboard.net",
      searchIndexable: true,
    }),
  ).toThrow(`Missing lobby content: ${expected}`);
});

test("初期HTMLはViteの盤画像URLをタイトルとナビで共用し、五目盤を共有する", () => {
  const manifest = Object.fromEntries(
    gameIds.map((game) => [
      `src/assets/lobby/${game === "four-gomoku" ? "gomoku" : game}.webp`,
      { file: lobbyBoardSources[game].slice(1) },
    ]),
  );
  const sources = lobbyBoardSourcesFromManifest(manifest);
  expect(sources["four-gomoku"]).toBe(sources.gomoku);
  for (const game of gameIds) {
    const html = renderPublicLobby(template, game, sources);
    const boards = [...html.matchAll(/<img\b[^>]*data-testid="lobby-board-preview"[^>]*>/g)];
    expect(boards).toHaveLength(2);
    for (const [board] of boards) expect(board).toContain(`src="${sources[game]}"`);
    expect(html).not.toContain("/src/assets/");
  }
  expect(renderGeneralLobby(template, sources)).toContain(`src="${sources["four-reversi"]}"`);
  expect(() => lobbyBoardSourcesFromManifest({})).toThrow("Missing built lobby board asset");
});

test("既定HTMLと全公開ロビーはブランド表記をそろえ、四人リバーシ・四人五目並べはtitleの語順をそろえる", async () => {
  const source = await Bun.file(new URL("../index.html", import.meta.url)).text();
  expect(source).toContain("<title>TetraBoard</title>");
  for (const html of [
    source,
    renderGeneralLobby(source, lobbyBoardSources),
    ...gameIds.map((game) => renderPublicLobby(source, game, lobbyBoardSources)),
  ]) {
    expect(html).not.toContain("Tetra Board");
    expect(html.match(/property="og:site_name" content="TetraBoard"/g)).toHaveLength(1);
  }
  for (const game of gameIds) {
    const html = renderPublicLobby(template, game, lobbyBoardSources);
    const { title, description } = lobbyMetadata[game];
    expect(title).toStartWith(gameCatalog[game].name);
    if (game === "four-reversi" || game === "four-gomoku") {
      expect(title).toEndWith("をブラウザで無料対戦 | TetraBoard");
      expect(
        [...title].reduce((width, char) => width + (char.charCodeAt(0) < 128 ? 0.5 : 1), 0),
      ).toBeLessThanOrEqual(33);
    }
    expect(description.length).toBeLessThanOrEqual(120);
    expect(html).toContain(`<title>${title}</title>`);
    expect(html).toContain(`name="description" content="${description}"`);
  }
});

test("初期HTMLで同じマークのSVG・ICO・iOS用PNGを宣言する", async () => {
  const source = await Bun.file(new URL("../index.html", import.meta.url)).text();
  const mock = await Bun.file(new URL("../tournamentMock.html", import.meta.url)).text();
  for (const html of [
    source,
    mock,
    renderGeneralLobby(source, lobbyBoardSources),
    ...gameIds.map((game) => renderPublicLobby(source, game, lobbyBoardSources)),
    renderNotFound(source),
  ]) {
    const head = html.match(/<head>([\s\S]*?)<\/head>/)?.[1]?.replace(/\s+/g, " ");
    expect(head?.match(/<link rel="(?:icon|apple-touch-icon)"[^>]*>/g)).toEqual([
      '<link rel="icon" type="image/vnd.microsoft.icon" sizes="16x16 32x32 48x48" href="/favicon.ico" />',
      '<link rel="icon" type="image/svg+xml" sizes="any" href="/assets/brand/tetraboard-favicon.svg" />',
      '<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />',
    ]);
  }

  const brand = new URL("../public/assets/brand/", import.meta.url);
  const favicon = await Bun.file(new URL("tetraboard-favicon.svg", brand)).text();
  const mark = await Bun.file(new URL("tetraboard-mark.svg", brand)).text();
  expect(favicon).toBe(mark.replace('viewBox="0 0 256 256"', 'viewBox="34 33 188 188"'));

  const ico = await Bun.file(new URL("../public/favicon.ico", import.meta.url)).arrayBuffer();
  const directory = new DataView(ico);
  expect(directory.getUint16(0, true)).toBe(0);
  expect(directory.getUint16(2, true)).toBe(1);
  expect(directory.getUint16(4, true)).toBe(3);
  const pngSignature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  for (const [index, size] of [16, 32, 48].entries()) {
    const entry = 6 + 16 * index;
    expect(directory.getUint8(entry)).toBe(size);
    expect(directory.getUint8(entry + 1)).toBe(size);
    const offset = directory.getUint32(entry + 12, true);
    expect(new Uint8Array(ico, offset, 8)).toEqual(pngSignature);
  }
  const png = await Bun.file(
    new URL("../public/apple-touch-icon.png", import.meta.url),
  ).arrayBuffer();
  expect(new Uint8Array(png, 0, 8)).toEqual(pngSignature);
  expect(new DataView(png).getUint32(16)).toBe(180);
  expect(new DataView(png).getUint32(20)).toBe(180);
});

test.each([
  {
    path: "/",
    html: renderGeneralLobby(template, lobbyBoardSources),
    title: "TetraBoard | 四人将棋・四人リバーシをブラウザで無料対戦",
    description:
      "四人将棋・四人リバーシ・四人五目並べなど6つのボードゲームをブラウザで無料対戦。登録不要でCPUや友達とすぐ遊べます。公開ルームの観戦や毎週の大会も楽しめます。",
  },
  {
    path: "/games/four-shogi",
    html: renderPublicLobby(template, "four-shogi", lobbyBoardSources),
    game: "four-shogi",
    title: "四人将棋（4人将棋）をブラウザで無料対戦｜登録不要 | TetraBoard",
    description:
      "9×9の盤を4人で囲む将棋、四人将棋（4人将棋）。ルールを図で確かめて、そのままブラウザで遊べます。無料・登録不要で、CPU戦も友達との対局もすぐ始められ、シングルス・ダブルスに対応。毎週土曜の夜には大会を開いています。",
  },
  {
    path: "/games/gomoku",
    html: renderPublicLobby(template, "gomoku", lobbyBoardSources),
    game: "gomoku",
    title: "五目並べを無料で2人対戦｜オンライン・Webブラウザで友達と・登録不要 | TetraBoard",
    description:
      "二人用の五目並べ（五目ならべ）をWebブラウザで無料オンライン対戦。登録・インストール不要で、招待URLから友達と遊べます。CPU戦でひとりでも練習でき、公開ルームでは禁手設定を選べます。スマホでもPCでも遊べ、対局の棋譜も見られます。",
  },
  {
    path: "/games/reversi",
    html: renderPublicLobby(template, "reversi", lobbyBoardSources),
    game: "reversi",
    title: "リバーシを無料でオンライン対戦｜友達と2人・CPU戦・登録不要 | TetraBoard",
    description:
      "リバーシ（オセロと同じ遊び方）をブラウザで無料オンライン対戦。登録不要で、招待URLを送るだけで友達と2人で遊べます。CPU戦でひとりでも練習でき、登録するとレート戦にも参加できます。スマホでもPCでも遊べ、棋譜も見られます。",
  },
  {
    path: "/games/shogi",
    html: renderPublicLobby(template, "shogi", lobbyBoardSources),
    game: "shogi",
    title: "将棋ゲームを無料で2人対戦｜オンライン・Webブラウザで友達と・登録不要 | TetraBoard",
    description:
      "二人用の将棋ゲームをWebブラウザで無料オンライン対戦。ダウンロード・登録不要で、招待URLから友達と対局できます。CPU戦でひとりでも練習でき、登録するとレート戦にも参加できます。スマホでもPCでも遊べ、対局の棋譜も見られます。",
  },
] as const)("$path の検索・OGP・Xのメタ情報は承認済みの文面と一致する", (page) => {
  const canonical = `https://tetraboard.net${page.path}`;
  expect(page.html).toContain(`<title>${page.title}</title>`);
  expect(page.html).toContain(`<meta name="description" content="${page.description}"`);
  expect(page.html).toContain(`<link rel="canonical" href="${canonical}" />`);
  expectPublicPageSocialTags(page.html, page, canonical, "game" in page ? page.game : undefined);
});

test("四人ゲームの初期HTMLは固有本文・正規URL・描画資産と通常リンクを持つ", () => {
  for (const [game, keyword, detail] of [
    ["four-reversi", "4人オセロ", "全滅手は禁止"],
    ["four-shogi", "4人将棋", "三人攻撃禁止は初期値ON"],
    ["four-gomoku", "四人五目並べ", "味方2色が混ざった五連"],
  ] as const) {
    const html = renderPublicLobby(template, game, lobbyBoardSources);
    expect(html.match(/<title>(.*?)<\/title>/)?.[1]).toContain(keyword);
    expect(lobbyMetadata[game].description).toContain(keyword);
    expect(lobbyMetadata[game].overview.split(keyword)).toHaveLength(2);
    expect(html).toContain(`href="https://tetraboard.net/games/${game}"`);
    expect(html).toContain('name="description"');
    expect(html).toContain('content="index,follow"');
    expect(html).toContain(detail);
    expect(html).toContain("練習対局が始まります");
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain(`href="${gameCatalog[game].lobbyPath}"`);
    expect(html).toContain('href="/posts"');
    expect(html).toContain('aria-label="メインナビゲーション"');
    expect(html).not.toContain('aria-label="ゲームを選択"');
    expect(html).toContain('src="/assets/app-123.js"');
    expect(html).toContain('href="/assets/app-123.css"');
    expect(html).not.toContain("noindex");
  }
});

test("四人将棋のロビーの初期HTMLは大会一覧へリンクする", () => {
  const html = renderPublicLobby(template, "four-shogi", lobbyBoardSources);
  expect(html).toMatch(/<a\b[^>]*href="\/tournaments"[^>]*>大会の日程と結果<\/a>/);
});

test("四人将棋のルールは初期HTMLに図・コツ・FAQ・メタ情報とロビー・大会へのリンクを持つ", () => {
  const html = renderFourShogiRules(template, lobbyBoardSources, resolveRulesDiagramAsset);
  expect(html).toMatch(/<h1\b[^>]*>四人将棋のルール<\/h1>/);
  expect(html).toContain(
    "<title>四人将棋のルール｜駒の動き・成り・禁じ手を図で解説｜TetraBoard</title>",
  );
  const description = html.match(/name="description" content="([^"]*)"/)![1]!;
  expect(description).toBe(
    "四人将棋（4人将棋）のルールを図で解説します。初期配置、駒の動きと成り、王手を受けた人の手番、持ち駒、禁じ手、シングルスとダブルスの違いに加え、勝ち方のコツとよくある質問も紹介します。ブラウザで無料で遊べます。",
  );
  expect([...description].length).toBeLessThanOrEqual(120);
  expect(html).toContain('name="robots" content="index,follow"');
  expect(html).toContain('rel="canonical" href="https://tetraboard.net/games/four-shogi/rules"');
  expectPublicPageSocialTags(
    html,
    fourShogiRulesMetadata,
    "https://tetraboard.net/games/four-shogi/rules",
    "four-shogi",
  );
  expect(html).toContain('data-public-lobby="four-shogi-rules"');
  expect(html).toContain("王手を受けた人の手番を優先");
  expect(html).toContain("成った銀と歩は金と同じ動きです。");
  expect(
    Array.from(html.matchAll(/<h2\b[^>]*>([^<]+)<\/h2>/g), ([, name]) => name).slice(-2),
  ).toEqual(["勝ち方のコツ", "よくある質問"]);
  expect(Array.from(html.matchAll(/<h3\b[^>]*>([^<]+)<\/h3>/g), ([, name]) => name)).toEqual([
    "王手で手番の順番が変わる",
    "3人の相手を同時に見る",
    "駒が少ないので1枚が重い",
    "脱落した人の駒を取る",
    "三人攻撃禁止を意識する",
    "通常の将棋との違いは？",
    "4人そろわなくても遊べる？",
    "大会はある？",
  ]);
  expect(html.match(/<div role="img" aria-label="[^"]+"/g)).toHaveLength(8);
  expect(html.match(/<img[^>]+src="\/assets\/board-wood-fixture1\.webp"/g)).toHaveLength(8);
  for (const kind of ["king2", "rook", "prom_rook", "gold", "silver", "pawn"])
    expect(html).toContain(`src="/assets/up_${kind}-fixture1.png"`);
  expect(html).toMatch(/<a\b[^>]*href="\/games\/four-shogi"[^>]*>四人将棋で遊ぶ<\/a>/);
  expect(html).toMatch(/<a\b[^>]*href="\/tournaments"[^>]*>大会の日程と結果<\/a>/);
  expect(html).toContain('src="/assets/app-123.js"');
  expect(html).toContain(`src="${lobbyBoardSources["four-shogi"]}"`);
});

test("利用ガイドの初期HTMLに8章・実在する11枚の画像・検索メタ情報がある", async () => {
  const directory = await mkdtemp(join(tmpdir(), "help-screenshots-"));
  const dist = pathToFileURL(`${directory}/`);
  try {
    await mkdir(new URL("assets/", dist));
    const webDirectory = fileURLToPath(new URL("../", import.meta.url));
    const manifest: Manifest = {};
    for (const { src } of Object.values(helpScreenshots)) {
      const file = `assets/${basename(src, ".webp")}-fixture1.webp`;
      await copyFile(src, new URL(file, dist));
      manifest[relative(webDirectory, src)] = { file };
    }
    const screenshots = await helpScreenshotsFromManifest(manifest, dist);
    const html = renderHowToPlay(template, lobbyBoardSources, screenshots);
    const title = "遊び方ガイド｜CPU対戦・友達の招待・大会への参加 | TetraBoard";
    const description = html.match(/name="description" content="([^"]*)"/)![1]!;
    const canonical = "https://tetraboard.net/how-to-play";
    expect(html).toContain(`<title>${title}</title>`);
    expect(description).toBe(
      "TetraBoardの使い方を画面のスクリーンショットで解説します。ゲームの選び方、CPU対戦、招待URLで友達と遊ぶ方法、公開ルームへの参加と観戦、棋譜の見方、大会への参加、アカウントの設定まで案内します。",
    );
    expect([...description].length).toBeLessThanOrEqual(120);
    expect(html).toContain('name="robots" content="index,follow"');
    expect(html).toContain(`rel="canonical" href="${canonical}"`);
    expectPublicPageSocialTags(html, { title, description }, canonical);
    expect(readJsonLd(html)).toEqual({
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "ホーム", item: "https://tetraboard.net/" },
        { "@type": "ListItem", position: 2, name: "遊び方ガイド", item: canonical },
      ],
    });
    expect(html).toContain('data-public-lobby="how-to-play"');
    expect(html).toContain('href="/posts"');
    expect(html).not.toContain('href="/how-to-play" aria-current="page"');
    expect(html).toMatch(/<h1\b[^>]*>TetraBoardの使い方<\/h1>/);
    expect(html).toContain("Google、XまたはDiscordで登録すると、");
    expect(html).toContain("Xはログイン方法に表示されている場合に使えます。");
    expect(
      [...html.matchAll(/<section\b[^>]*>[\s\S]*?<h2\b[^>]*>([^<]+)<\/h2>/g)].map(
        ([, heading]) => heading,
      ),
    ).toEqual([
      "ゲームを選ぶ",
      "CPUと遊ぶ",
      "友達を招待する",
      "公開ルームに参加・観戦する",
      "対局画面を使う",
      "対局の記録を見る",
      "大会に参加する",
      "アカウントと設定",
    ]);
    const images = [...html.matchAll(/<figure\b[^>]*>[\s\S]*?<img\b[^>]*\bsrc="([^"]+)"/g)].map(
      ([, src]) => src!,
    );
    expect(images).toHaveLength(11);
    expect(images.toSorted()).toEqual(
      Object.values(manifest)
        .map(({ file }) => `/${file}`)
        .toSorted(),
    );
    for (const src of images)
      expect(await Bun.file(new URL(src.slice(1), dist)).exists()).toBe(true);
    await rm(new URL(screenshots.home.src.slice(1), dist));
    await expect(helpScreenshotsFromManifest(manifest, dist)).rejects.toThrow("ENOENT");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("サイトマップは総合と6ゲームのロビー、四人将棋のルール、利用ガイドを掲載する", () => {
  const xml = renderSitemap();
  expect(xml).toContain('xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"');
  expect(xml.match(/<loc>/g)).toHaveLength(9);
  expect(xml.match(/<lastmod>/g)).toHaveLength(9);
  for (const [url, lastModified] of [
    ["https://tetraboard.net/", "2026-12-02"],
    [`https://tetraboard.net${fourShogiRulesPath}`, "2026-11-24"],
    ["https://tetraboard.net/how-to-play", "2026-12-09"],
    ["https://tetraboard.net/games/shogi", "2026-12-09"],
    ["https://tetraboard.net/games/gomoku", "2026-12-09"],
    ...(["four-shogi", "four-reversi", "four-gomoku", "reversi"] as const).map((game) => [
      `https://tetraboard.net${gameCatalog[game].lobbyPath}`,
      game === "four-shogi" ? "2026-12-07" : lobbyMetadata[game].lastModified,
    ]),
  ]) {
    expect(lastModified!).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(new Date(lastModified!).toISOString().slice(0, 10)).toBe(lastModified);
    expect(xml).toContain(`<url><loc>${url}</loc><lastmod>${lastModified}</lastmod></url>`);
  }
  expect(xml).toContain("https://tetraboard.net/games/four-shogi</loc>");
  expect(xml).not.toContain("/practice");
  expect(xml).toContain("https://tetraboard.net/games/four-reversi</loc>");
  expect(xml).not.toContain("https://tetraboard.net/posts</loc>");
  expect(robotsText).toBe(
    "User-agent: *\nAllow: /\nSitemap: https://tetraboard.net/sitemap.xml\nSitemap: https://tetraboard.net/sitemap-posts.xml\n",
  );
  const html = renderNotFound(template);
  expectPublicLegalLinks(html);
  expect(html).toContain("ページが見つかりません。");
  expect(html).toContain('content="noindex,follow"');
  expect(html).toContain('href="/games/four-shogi"');
});

test("メタ情報の特殊文字をエスケープし、不正な生成テンプレートを拒否する", () => {
  expect(escapeHtml('<script title="A&B">')).toBe("&lt;script title=&quot;A&amp;B&quot;&gt;");
  expect(() => renderPublicLobby("<html></html>", "four-shogi", lobbyBoardSources)).toThrow(
    "template markers",
  );
});

test("総合ロビーの初期HTMLは全ゲームへの入口と正規URLを持つ", () => {
  const html = renderGeneralLobby(template, lobbyBoardSources);
  expectPublicLegalLinks(html);
  expect(html).toContain('data-public-lobby="all"');
  expect(html).toContain('href="https://tetraboard.net/"');
  expect(html).toContain("<h1>総合ロビー</h1>");
  expect(html).not.toContain("今すぐCPUと1局");
  expect(html).not.toContain('href="/games/four-shogi/practice');
  expect(html).toMatch(
    /<nav[^>]*aria-label="メインナビゲーション"[\s\S]*?href="\/posts"[\s\S]*?掲示板<\/a>/,
  );
  expect(html).toMatch(
    /id="game-list-title"[^>]*>ゲーム一覧<\/h2><a[^>]*href="\/how-to-play"[^>]*>遊び方ガイド<\/a>/,
  );
  expect(html).not.toContain("chat-1");
});
