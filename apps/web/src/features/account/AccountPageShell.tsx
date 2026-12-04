import { cn } from "@heroui/react";
import { defaultGameId, gameCatalog, type GameId } from "@tetraboard/protocol/games";
import type { ReactNode } from "react";
import { AppButtonLink } from "../../shared/ui/AppButton";
import { AppHeader } from "../../shared/ui/AppHeader";
import { appThemeClasses, gameThemes } from "../../shared/ui/appTheme";
import { appPageWidthClasses } from "../../shared/ui/pageLayout";
import { PrivacyLinks } from "../privacy/PrivacyLinks";
import { AccountMenu } from "./AccountMenu";

export function AccountPageShell({
  children,
  layout = "form",
  game = defaultGameId,
  lobbyPath = gameCatalog[defaultGameId].lobbyPath,
  profile,
  navigation,
}: {
  children: ReactNode;
  layout?: "form" | "profile" | "login";
  game?: GameId;
  lobbyPath?: string;
  profile?: ReactNode;
  navigation?: ReactNode;
}) {
  const profileLayout = layout === "profile";
  const loginLayout = layout === "login";
  return (
    <div
      className={cn(
        "app-theme min-h-dvh text-ink",
        !profileLayout && "lobby-background",
        loginLayout && "flex flex-col",
      )}
    >
      <AppHeader homeTo="/" homeLabel="TetraBoard ロビー" theme={gameThemes[game]}>
        <AccountMenu />
      </AppHeader>
      <div
        className={
          profileLayout
            ? cn(
                "lobby-background text-ink min-h-[calc(100dvh-69px)] [@media(max-width:650px)]:min-h-[calc(100dvh-61px)]",
                appThemeClasses[gameThemes[game]],
              )
            : "contents"
        }
      >
        <main
          className={cn(
            "flex flex-col gap-5 py-8",
            profileLayout
              ? appPageWidthClasses
              : loginLayout
                ? "mx-auto w-full max-w-[600px] flex-1 justify-center px-5"
                : "mx-auto max-w-[600px] px-5",
          )}
        >
          {profileLayout && (
            <>
              {profile}
              {navigation}
            </>
          )}
          {children}
          <PrivacyLinks includeCommerce />
          {!profileLayout && (
            <div className={loginLayout ? "text-center" : undefined}>
              <AppButtonLink to={lobbyPath} appearance="quiet">
                ロビーへ
              </AppButtonLink>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
