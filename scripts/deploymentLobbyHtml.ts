import { gameCatalog, type GameId } from "../packages/protocol/src/games";
import { generalLobbyMetadata, lobbyMetadata } from "../packages/protocol/src/lobbyMetadata";
import { allBoardPath } from "../apps/web/src/shared/siteNavigation";

export function validateDeploymentGeneralLobbyHtml(
  html: string,
  { publicOrigin }: { publicOrigin: string },
): void {
  if (
    !html.includes(generalLobbyMetadata.title) ||
    !html.includes('data-public-lobby="all"') ||
    !html.includes(`href="${publicOrigin}/"`)
  )
    throw new Error("Missing general lobby metadata");
}

export function validateDeploymentLobbyHtml(
  html: string,
  game: GameId,
  { publicOrigin, searchIndexable }: { publicOrigin: string; searchIndexable: boolean },
): void {
  for (const expected of [
    `<title>${lobbyMetadata[game].title}</title>`,
    `href="${publicOrigin}${gameCatalog[game].lobbyPath}"`,
    `content="${searchIndexable ? "index,follow" : "noindex,follow"}"`,
    'name="description"',
    `data-public-lobby="${game}"`,
    lobbyMetadata[game].overview,
  ])
    if (!html.includes(expected)) throw new Error(`Missing lobby content: ${expected}`);

  const navigation = html.match(
    /<nav\b[^>]*aria-label="メインナビゲーション"[^>]*>([\s\S]*?)<\/nav>/,
  )?.[1];
  if (!navigation) throw new Error("Missing lobby navigation");
  for (const path of ["/", allBoardPath, gameCatalog[game].lobbyPath]) {
    const expected = `href="${path}"`;
    if (!navigation.includes(expected)) throw new Error(`Missing lobby navigation: ${expected}`);
  }
}
