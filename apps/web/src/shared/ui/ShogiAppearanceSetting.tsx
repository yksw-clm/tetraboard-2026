import { lazy, Suspense, useContext, type ComponentType, type ReactNode } from "react";
import { Label, RadioGroup } from "@heroui/react";
import {
  shogiAppearanceIds,
  type ShogiAppearanceId,
  shogiAppearances,
  isShogiAppearanceId,
} from "@tetraboard/shogi-ui/presentation";
import { AccountContext } from "../../features/account/useAccount";
import {
  ShogiAppearanceSettingsContext,
  useShogiAppearanceSettings,
  useShogiAppearanceVisibility,
} from "../useShogiAppearanceSettings";
import { AppRadio } from "./AppRadio";

const ShogiAppearancePreview = lazy<ComponentType<{ id: ShogiAppearanceId }>>(() =>
  import("./ShogiAppearancePreviews").catch(() => ({ default: () => null })),
);

export type ShogiAppearanceSettingProps = { children: (visible: boolean) => ReactNode };

function ShogiAppearanceChoices({
  settings,
  children,
}: ShogiAppearanceSettingProps & {
  settings: ReturnType<typeof useShogiAppearanceSettings>;
}) {
  useShogiAppearanceVisibility("settings", settings.available);
  if (!settings.available) return children(false);
  return (
    <>
      <RadioGroup
        orientation="horizontal"
        className="gap-2 border-t border-line pt-3"
        value={settings.selected}
        onChange={(value) => {
          if (isShogiAppearanceId(value)) settings.select(value);
        }}
      >
        <Label className="text-sm text-ink font-[650]">将棋の盤と駒</Label>
        <div className="grid grid-cols-3 gap-2">
          {shogiAppearanceIds.map((id) => {
            const { face, lines, label } = shogiAppearances[id];
            return (
              <AppRadio key={id} value={id} aria-label={label} className="min-w-0">
                <AppRadio.Content className="w-full flex-col gap-1 rounded-control py-1 text-xs">
                  <span
                    aria-hidden="true"
                    className="grid size-9 place-items-center rounded-md border border-solid"
                    style={{ backgroundColor: face, borderColor: lines }}
                  >
                    <Suspense fallback={null}>
                      <ShogiAppearancePreview id={id} />
                    </Suspense>
                  </span>
                  <span className="flex items-center gap-1">
                    <AppRadio.Control>
                      <AppRadio.Indicator />
                    </AppRadio.Control>
                    {label}
                  </span>
                </AppRadio.Content>
              </AppRadio>
            );
          })}
        </div>
      </RadioGroup>
      {children(true)}
    </>
  );
}

function HeaderShogiAppearanceSetting({ children }: ShogiAppearanceSettingProps) {
  return (
    <ShogiAppearanceChoices settings={useShogiAppearanceSettings({ recheckWhileVisible: true })}>
      {children}
    </ShogiAppearanceChoices>
  );
}

export default function ShogiAppearanceSetting({ children }: ShogiAppearanceSettingProps) {
  const settings = useContext(ShogiAppearanceSettingsContext);
  const account = useContext(AccountContext);
  if (settings)
    return <ShogiAppearanceChoices settings={settings}>{children}</ShogiAppearanceChoices>;
  return account ? (
    <HeaderShogiAppearanceSetting>{children}</HeaderShogiAppearanceSetting>
  ) : (
    children(false)
  );
}
