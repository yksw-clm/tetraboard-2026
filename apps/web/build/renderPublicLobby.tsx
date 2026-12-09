import type { RulesDiagramAssetResolver } from "../src/features/lobby/FourShogiRuleDiagrams";
import { fourShogiRulesMetadata } from "../src/seo/fourShogiRulesMetadata";
import { howToPlayMetadata, howToPlayPath } from "../src/seo/howToPlayMetadata";
import { HowToPlayPage } from "../src/features/help/HowToPlayPage";
import type { helpScreenshots } from "../src/features/help/helpScreenshots";
import { appThemeClasses, gameThemes } from "../src/shared/ui/appTheme";
import { Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  renderBreadcrumbJsonLd,
  renderBreadcrumbWithFaqJsonLd,
  renderWebSiteJsonLd,
} from "@tetraboard/protocol";
import {
  defaultGameId,
  fourShogiRulesPath,
  gameCatalog,
  gameIds,
  type GameId,
} from "@tetraboard/protocol/games";
import { openGraphTags } from "@tetraboard/protocol/room-sharing";
import { publicLegalPages } from "@tetraboard/protocol/legal-pages";
import { GameIntroduction } from "../src/seo/GameIntroduction";
import { InitialNavigation } from "../src/seo/InitialNavigation";
import { FourShogiRulesPage } from "../src/features/lobby/FourShogiRulesPage";
import { StaticRouter } from "react-router";
import { LobbyBoardPreview } from "../src/features/lobby/LobbyBoardPreview";
import { LobbyGameListHeading } from "../src/features/lobby/LobbyGameListHeading";
import type { LobbyBoardSources } from "./lobbyBoardAssets";
import {
  generalLobbyMetadata,
  lobbyCanonical,
  lobbyMetadata,
  publicOrigin,
  searchIndexable,
} from "../src/seo/lobbyMetadata";
import { lobbyQuestions } from "../src/seo/lobbyQuestions";

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function renderPublicPage(
  template: string,
  page: { title: string; description: string },
  canonical: string,
  marker: string,
  body: string,
  structuredData: string,
  game?: GameId,
): string {
  if (!template.includes('<div id="root"></div>') || !/<title>.*?<\/title>/.test(template))
    throw new Error("Missing public lobby template markers");
  const socialTags = openGraphTags(page, canonical, game)
    .map(({ kind, key, value }) => `<meta ${kind}="${key}" content="${escapeHtml(value)}" />`)
    .join("");
  const metadata = `<title>${escapeHtml(page.title)}</title><meta name="description" content="${escapeHtml(page.description)}" /><meta name="robots" content="${searchIndexable ? "index,follow" : "noindex,follow"}" /><link rel="canonical" href="${canonical}" />`;
  return template
    .replace(/<meta property="og:site_name"[^>]*>/g, "")
    .replace(/<title>.*?<\/title>/, () => metadata + socialTags + structuredData)
    .replace('<div id="root"></div>', `<div id="root" data-public-lobby="${marker}">${body}</div>`);
}

function PublicLegalNavigation() {
  return (
    <nav aria-label="規約とプライバシー">
      {publicLegalPages.map(({ path, label }, index) => (
        <Fragment key={path}>
          {index > 0 && " "}
          <a href={path}>{label}</a>
        </Fragment>
      ))}
    </nav>
  );
}

export function renderPublicLobby(
  template: string,
  game: GameId,
  boardSources: LobbyBoardSources,
): string {
  const { heading } = lobbyMetadata[game];
  const body = renderToStaticMarkup(
    <div className="app-theme flex min-h-dvh flex-col text-ink">
      <InitialNavigation game={game} current="lobby" boardSrc={boardSources[game]} />
      <div className={`lobby-background flex-1 text-ink ${appThemeClasses[gameThemes[game]]}`}>
        <main className="max-w-[1148px] mx-auto px-5 py-6 flex flex-col gap-5">
          <div className={`flex items-center gap-5${heading ? " max-sm:gap-2.5" : ""}`}>
            <span
              className={`grid size-16 shrink-0 place-items-center${heading ? " max-sm:size-10" : ""}`}
            >
              <LobbyBoardPreview
                game={game}
                src={boardSources[game]}
                compact
                className={heading ? "!w-12 max-sm:!w-9" : "!w-12"}
              />
            </span>
            <h1
              className={
                heading ? "text-lg font-bold break-keep sm:text-2xl" : "text-3xl font-bold"
              }
            >
              {heading ? (
                <>
                  {heading[0]}
                  <wbr />
                  <span className="whitespace-nowrap">{heading[1]}</span>
                </>
              ) : (
                gameCatalog[game].name
              )}
            </h1>
          </div>
          <GameIntroduction game={game} />
          <p role="status" data-startup-status>
            対局画面を読み込んでいます…
          </p>
          <a
            data-startup-reload
            className="text-brand underline"
            href={gameCatalog[game].lobbyPath}
          >
            再読み込み
          </a>
          <noscript>対局するにはJavaScriptを有効にしてください。</noscript>
          <PublicLegalNavigation />
        </main>
      </div>
    </div>,
  );
  const canonical = lobbyCanonical(game);
  const home = `${publicOrigin}/`;
  const page = { name: gameCatalog[game].name, url: canonical };
  const questions = game === "shogi" || game === "gomoku" ? lobbyQuestions[game] : undefined;
  return renderPublicPage(
    template,
    lobbyMetadata[game],
    canonical,
    game,
    body,
    questions
      ? renderBreadcrumbWithFaqJsonLd(home, page, questions)
      : renderBreadcrumbJsonLd(home, page),
    game,
  );
}

export function renderFourShogiRules(
  template: string,
  boardSources: LobbyBoardSources,
  resolveDiagramAsset: RulesDiagramAssetResolver,
): string {
  const body = renderToStaticMarkup(
    <StaticRouter location={fourShogiRulesPath}>
      <FourShogiRulesPage
        header={<InitialNavigation game="four-shogi" boardSrc={boardSources["four-shogi"]} />}
        resolveDiagramAsset={resolveDiagramAsset}
      />
    </StaticRouter>,
  );
  const canonical = `${publicOrigin}${fourShogiRulesPath}`;
  return renderPublicPage(
    template,
    fourShogiRulesMetadata,
    canonical,
    "four-shogi-rules",
    body,
    renderBreadcrumbJsonLd(
      `${publicOrigin}/`,
      { name: gameCatalog["four-shogi"].name, url: lobbyCanonical("four-shogi") },
      { name: "ルール", url: canonical },
    ),
    "four-shogi",
  );
}

export function renderHowToPlay(
  template: string,
  boardSources: LobbyBoardSources,
  screenshots: typeof helpScreenshots,
): string {
  const body = renderToStaticMarkup(
    <StaticRouter location={howToPlayPath}>
      <HowToPlayPage
        header={<InitialNavigation boardSrc={boardSources[defaultGameId]} />}
        screenshots={screenshots}
      />
    </StaticRouter>,
  );
  const canonical = `${publicOrigin}${howToPlayPath}`;
  return renderPublicPage(
    template,
    howToPlayMetadata,
    canonical,
    "how-to-play",
    body,
    renderBreadcrumbJsonLd(`${publicOrigin}/`, { name: "遊び方ガイド", url: canonical }),
  );
}

export function renderNotFound(template: string): string {
  return template
    .replace(
      /<title>.*?<\/title>/,
      '<title>ページが見つかりません | TetraBoard</title><meta name="robots" content="noindex,follow" />',
    )
    .replace(
      '<div id="root"></div>',
      renderToStaticMarkup(
        <div id="root">
          <main>
            <h1>ページが見つかりません。</h1>
            {gameIds.map((game) => (
              <p key={game}>
                <a href={gameCatalog[game].lobbyPath}>{gameCatalog[game].name}のロビーへ</a>
              </p>
            ))}
            <PublicLegalNavigation />
          </main>
        </div>,
      ),
    );
}

export function renderGeneralLobby(template: string, boardSources: LobbyBoardSources): string {
  const body = renderToStaticMarkup(
    <div className="app-theme flex min-h-dvh flex-col text-ink">
      <InitialNavigation current="home" boardSrc={boardSources[defaultGameId]} />
      <div className="lobby-background flex-1">
        <main className="max-w-[1148px] mx-auto px-5 py-6 flex flex-col gap-5">
          <h1>総合ロビー</h1>
          <p>{generalLobbyMetadata.description}</p>
          <section aria-labelledby="game-list-title">
            <StaticRouter location="/">
              <LobbyGameListHeading />
            </StaticRouter>
            <ul>
              {gameIds.map((game) => (
                <li key={game}>
                  <a href={gameCatalog[game].lobbyPath}>{gameCatalog[game].name}</a>
                </li>
              ))}
            </ul>
          </section>
          <p role="status" data-startup-status>
            ロビーを読み込んでいます…
          </p>
          <a data-startup-reload href="/">
            再読み込み
          </a>
          <noscript>参加・観戦するにはJavaScriptを有効にしてください。</noscript>
          <PublicLegalNavigation />
        </main>
      </div>
    </div>,
  );
  const canonical = `${publicOrigin}/`;
  return renderPublicPage(
    template,
    generalLobbyMetadata,
    canonical,
    "all",
    body,
    renderWebSiteJsonLd(canonical),
  );
}

export const robotsText = `User-agent: *\nAllow: /\n${searchIndexable ? `Sitemap: ${publicOrigin}/sitemap.xml\nSitemap: ${publicOrigin}/sitemap-posts.xml\n` : ""}`;
export function renderSitemap(): string {
  const pages = searchIndexable
    ? [
        { url: `${publicOrigin}/`, lastModified: generalLobbyMetadata.lastModified },
        ...gameIds.map((game) => ({
          url: lobbyCanonical(game),
          lastModified: lobbyMetadata[game].lastModified,
        })),
        {
          url: `${publicOrigin}${fourShogiRulesPath}`,
          lastModified: fourShogiRulesMetadata.lastModified,
        },
        { url: `${publicOrigin}${howToPlayPath}`, lastModified: howToPlayMetadata.lastModified },
      ]
    : [];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${pages.map(({ url, lastModified }) => `<url><loc>${escapeHtml(url)}</loc><lastmod>${escapeHtml(lastModified)}</lastmod></url>`).join("")}</urlset>\n`;
}
