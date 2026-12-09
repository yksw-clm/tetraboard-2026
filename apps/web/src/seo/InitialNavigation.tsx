import { defaultGameId, gameCatalog, type GameId } from "@tetraboard/protocol/games";
import { LobbyBoardPreview } from "../features/lobby/LobbyBoardPreview";
import { allBoardPath } from "../shared/siteNavigation";
import { AppIcon } from "../shared/ui/AppIcon";
import { HeaderBrand, headerBrandLinkClasses } from "../shared/ui/HeaderBrand";
import {
  appHeaderClasses,
  appHeaderHeightClasses,
  appHeaderWidthClasses,
} from "../shared/ui/pageLayout";

export function InitialNavigation({
  game = defaultGameId,
  current,
  boardSrc,
}: {
  game?: GameId;
  current?: "home" | "lobby";
  boardSrc?: string;
}) {
  return (
    <header className={appHeaderClasses}>
      <div className={`${appHeaderWidthClasses} flex flex-wrap items-center gap-x-5`}>
        <div className={`${appHeaderHeightClasses} flex items-center`}>
          <a href="/" aria-label="TetraBoard" className={headerBrandLinkClasses}>
            <HeaderBrand />
          </a>
        </div>
        <nav
          aria-label="メインナビゲーション"
          className="flex items-center gap-5 text-sm font-bold"
        >
          <a
            href="/"
            aria-current={current === "home" ? "page" : undefined}
            className="inline-flex min-h-11 items-center gap-2 text-brand no-underline"
          >
            <AppIcon name="home" />
            ホーム
          </a>
          <a
            href={allBoardPath}
            className="inline-flex min-h-11 items-center gap-2 text-muted no-underline"
          >
            <AppIcon name="chat" />
            掲示板
          </a>
          <a
            href={gameCatalog[game].lobbyPath}
            aria-current={current === "lobby" ? "page" : undefined}
            className="inline-flex min-h-11 items-center gap-2 text-brand no-underline"
          >
            <span className="grid size-6 place-items-center [&_img]:w-5 [&_img]:max-h-6 [&_img]:object-contain [&_img]:rotate-0 [&_img]:shadow-none">
              <LobbyBoardPreview game={game} src={boardSrc} compact />
            </span>
            {gameCatalog[game].name}
          </a>
        </nav>
      </div>
    </header>
  );
}
