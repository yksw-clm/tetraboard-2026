import { lazy, Suspense, useContext, type ComponentType, type ReactNode } from "react";
import { AccountContext } from "../../features/account/useAccount";
import type { BoardAppearanceFamily } from "../boardAppearance";
import { useSavedBoardAppearance, useVerifiedBoardAppearance } from "../useVerifiedBoardAppearance";
import {
  BoardAppearanceSettingsContext,
  useBoardAppearanceVisibility,
} from "../useBoardAppearanceSettings";

export type BoardAppearanceChoicesProps = {
  selected: string;
  onSelect: (value: string) => void;
};

const choices = {
  shogi: lazy<ComponentType<BoardAppearanceChoicesProps>>(() =>
    import("./ShogiAppearanceChoices").catch(() => ({ default: () => null })),
  ),
  reversi: lazy<ComponentType<BoardAppearanceChoicesProps>>(() =>
    import("./ReversiAppearanceChoices").catch(() => ({ default: () => null })),
  ),
  gomoku: lazy<ComponentType<BoardAppearanceChoicesProps>>(() =>
    import("./GomokuAppearanceChoices").catch(() => ({ default: () => null })),
  ),
} satisfies Record<BoardAppearanceFamily, ComponentType<BoardAppearanceChoicesProps>>;

type Settings = Pick<ReturnType<typeof useVerifiedBoardAppearance>, "profileId" | "select">;
export type BoardAppearanceSettingProps = {
  scope: "header" | "board";
  children: (visible: boolean) => ReactNode;
};

function FamilyChoices({
  family,
  settings,
}: {
  family: BoardAppearanceFamily;
  settings: Settings;
}) {
  const selected = useSavedBoardAppearance(settings.profileId, family);
  const Choices = choices[family];
  return <Choices selected={selected} onSelect={(value) => settings.select(family, value)} />;
}

function VisibleChoices({
  families,
  settings,
  children,
}: {
  families: BoardAppearanceFamily[];
  settings: Settings;
  children: (visible: boolean) => ReactNode;
}) {
  const available = settings.profileId !== null;
  useBoardAppearanceVisibility("settings", available);
  if (!available) return children(false);
  return (
    <Suspense fallback={children(false)}>
      <div className="mt-3 grid gap-3">
        {families.map((family) => (
          <FamilyChoices key={family} family={family} settings={settings} />
        ))}
      </div>
      {children(true)}
    </Suspense>
  );
}

function HeaderAppearanceSetting({ children }: Pick<BoardAppearanceSettingProps, "children">) {
  const settings = useVerifiedBoardAppearance({ recheckWhileVisible: true });
  return (
    <VisibleChoices families={Object.keys(choices) as BoardAppearanceFamily[]} settings={settings}>
      {children}
    </VisibleChoices>
  );
}

export default function BoardAppearanceSetting({ scope, children }: BoardAppearanceSettingProps) {
  const settings = useContext(BoardAppearanceSettingsContext);
  const account = useContext(AccountContext);
  if (scope === "board") {
    return settings ? (
      <VisibleChoices families={[settings.family]} settings={settings}>
        {children}
      </VisibleChoices>
    ) : (
      children(false)
    );
  }
  return account ? <HeaderAppearanceSetting>{children}</HeaderAppearanceSetting> : children(false);
}
