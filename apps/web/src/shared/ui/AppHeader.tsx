import { AccountMenu } from "../../features/account/AccountMenu";
import { useIsSupporter } from "../../features/account/useSupporterAvatarFrame";
import { NotificationBell } from "../../features/notifications/NotificationBell";
import { useId, type MouseEventHandler, type ReactNode } from "react";
import { Link } from "react-router";
import { cn } from "@heroui/react";
import { getTournamentSettings } from "@tetraboard/protocol";
import { appHeaderClasses, appHeaderHeightClasses, appHeaderWidthClasses } from "./pageLayout";
import { HeaderBrand, headerBrandLinkClasses } from "./HeaderBrand";
import { AppNavigation, type AppNavigationHandler } from "./AppNavigation";
import { BrowserSettingsButton } from "./BrowserSettings";
import { appThemeClasses, gameThemes, type AppTheme } from "./appTheme";
import { useActiveTournaments } from "../../features/tournaments/useActiveTournaments";
import { AppIcon } from "./AppIcon";
import { useRoomEntryVisit } from "../useRoomEntryVisit";

export function AppHeader({
  homeTo,
  homeLabel,
  onLogoClick,
  onNavigate,
  children,
  theme,
}: {
  homeTo: string;
  homeLabel: string;
  onLogoClick?: MouseEventHandler<HTMLAnchorElement>;
  onNavigate?: AppNavigationHandler;
  children?: ReactNode;
  theme?: AppTheme;
}) {
  const { tournaments } = useActiveTournaments();
  const appearanceVisit = useRoomEntryVisit();
  const isSupporter = useIsSupporter();
  const premiumId = useId();
  const active = tournaments[0];
  return (
    <>
      <header className={appHeaderClasses}>
        <div
          className={cn(
            appHeaderWidthClasses,
            appHeaderHeightClasses,
            "flex items-center justify-between gap-5 [@media(max-width:1023px)]:gap-3 [@media(max-width:767px)]:gap-2",
          )}
        >
          <Link
            className={headerBrandLinkClasses}
            to={homeTo}
            aria-label={homeLabel}
            aria-describedby={isSupporter ? premiumId : undefined}
            onClick={onLogoClick}
          >
            <HeaderBrand>
              {isSupporter && (
                <span
                  id={premiumId}
                  className="pointer-events-none absolute top-full left-0 -mt-1 rounded-full bg-amber-100 px-1.5 text-[10px]/[14px] font-semibold tracking-normal text-amber-900"
                >
                  Premium
                </span>
              )}
            </HeaderBrand>
          </Link>
          <AppNavigation onNavigate={onNavigate} />
          <div className="ml-auto flex shrink-0 items-center gap-2 sm:gap-4 [@media(max-width:1023px)]:gap-2">
            {active && (
              <Link
                to={`/tournaments/${active.id}`}
                aria-label={`${active.name} 開催中${tournaments.length > 1 ? `（ほか${tournaments.length - 1}件）` : ""}`}
                className={cn(
                  "inline-flex min-h-11 min-w-11 justify-center items-center gap-1 rounded-control px-1 text-[11px] font-bold text-brand no-underline hover:bg-surface-muted focus-visible:outline-[3px] focus-visible:outline-focus md:gap-2 md:px-2 md:text-xs",
                  appThemeClasses[gameThemes[getTournamentSettings(active).game]],
                )}
                onClick={(event) => {
                  if (
                    !onNavigate ||
                    event.defaultPrevented ||
                    event.button !== 0 ||
                    event.metaKey ||
                    event.ctrlKey ||
                    event.shiftKey ||
                    event.altKey
                  )
                    return;
                  event.preventDefault();
                  onNavigate(`/tournaments/${active.id}`);
                }}
              >
                <AppIcon name="trophy" className="size-4" />
                <span className="[@media(max-width:429px)]:hidden">
                  大会開催中
                  {tournaments.length > 1 && (
                    <span className="ml-1">+{tournaments.length - 1}</span>
                  )}
                </span>
              </Link>
            )}
            <div className="[@media(max-width:767px)]:hidden">{children ?? <AccountMenu />}</div>
            <NotificationBell />
            <BrowserSettingsButton theme={theme} appearanceVisit={appearanceVisit} />
          </div>
        </div>
      </header>
      <AppNavigation mobile onNavigate={onNavigate} />
    </>
  );
}
