import { gameCatalog, type GameId } from "@tetraboard/protocol/games";
import { cn } from "@heroui/react";
import { LobbyBoardPreview } from "../lobby/LobbyBoardPreview";
import { AppIcon } from "../../shared/ui/AppIcon";
import { gameAccentClasses } from "../../shared/ui/appTheme";

export function ProfileDetails({
  profileMessage,
  favoriteGames,
}: {
  profileMessage?: string;
  favoriteGames?: readonly GameId[];
}) {
  return (
    <>
      <ProfileMessage text={profileMessage} />
      <ProfileFavoriteGames games={favoriteGames} />
    </>
  );
}

export function ProfileMessage({ text }: { text?: string }) {
  if (!text) return null;
  return (
    <div
      aria-label="ひとこと"
      className="relative rounded-control border border-solid border-line bg-surface-muted p-3 text-sm leading-relaxed"
    >
      <span
        aria-hidden="true"
        className="absolute -top-[7px] left-[18px] size-3 rotate-45 border-0 border-t border-l border-solid border-line bg-surface-muted"
      />
      <p className="relative m-0 wrap-anywhere">{text}</p>
    </div>
  );
}

export function ProfileFavoriteGames({
  games,
  inCard = false,
}: {
  games?: readonly GameId[];
  inCard?: boolean;
}) {
  if (!games?.length) return null;
  return (
    <section
      aria-label="お気に入りゲーム"
      className={cn("flex min-w-0 gap-2", inCard ? "items-start" : "flex-col")}
    >
      {inCard ? (
        <AppIcon name="heart" className="mt-2 size-4 text-muted" />
      ) : (
        <p className="m-0 text-xs text-muted">お気に入りゲーム</p>
      )}
      <ul
        role={inCard ? "list" : undefined}
        className={cn("m-0 flex list-none flex-wrap gap-1.5 p-0", inCard && "min-w-0")}
      >
        {games.map((game) => (
          <li
            key={game}
            className={cn(
              gameAccentClasses[game],
              "inline-flex min-h-8 max-w-full items-center gap-1.5 rounded-full bg-[color-mix(in_srgb,var(--game-accent)_8%,white)] px-2 py-1 text-xs font-semibold text-[var(--game-accent)]",
            )}
          >
            <LobbyBoardPreview game={game} compact className="!w-5 !rotate-0 !shadow-none" />
            <span className="min-w-0 wrap-anywhere">{gameCatalog[game].name}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
