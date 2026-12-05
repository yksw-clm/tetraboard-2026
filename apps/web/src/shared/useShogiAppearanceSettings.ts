import { createContext, useContext, useEffect, useSyncExternalStore } from "react";
import type { ShogiAppearanceId } from "@tetraboard/shogi-ui/presentation";
import { useAccount } from "../features/account/useAccount";
import {
  accountRequestGeneration,
  isCurrentAccountRequest,
} from "../features/account/accountRequestScope";
import { useActiveSupporterMembership } from "../features/supporter/useActiveSupporterMembership";
import { shogiAppearanceSettings } from "./shogiAppearanceSettings";

type AppearanceSettings = {
  available: boolean;
  selected: ShogiAppearanceId;
  select: (value: ShogiAppearanceId) => void;
};

export const ShogiAppearanceSettingsContext = createContext<
  | (AppearanceSettings & {
      setBoardVisible: (visible: boolean) => void;
      setSettingsVisible: (visible: boolean) => void;
    })
  | null
>(null);
const classic = () => "classic" as const;

export function useShogiAppearanceVisibility(source: "board" | "settings", visible: boolean) {
  const settings = useContext(ShogiAppearanceSettingsContext);
  const setVisible = source === "board" ? settings?.setBoardVisible : settings?.setSettingsVisible;
  useEffect(() => {
    if (!setVisible || !visible) return;
    setVisible(true);
    return () => setVisible(false);
  }, [setVisible, visible]);
}

export function useShogiAppearanceSettings({
  page,
  recheckWhileVisible = false,
}: { page?: string; recheckWhileVisible?: boolean } = {}): AppearanceSettings {
  const { user, generation = accountRequestGeneration(), isConfirmedSession } = useAccount();
  const membership = useActiveSupporterMembership({
    page,
    recheckWhileVisible: recheckWhileVisible && Boolean(user?.profileId),
  });
  const profileId = membership ? (user?.profileId ?? null) : null;
  const selected = useSyncExternalStore(
    shogiAppearanceSettings.subscribe,
    () => shogiAppearanceSettings.getSnapshot(profileId),
    classic,
  );

  return {
    available: Boolean(profileId),
    selected,
    select(value) {
      if (
        !profileId ||
        !membership ||
        (membership.until !== null && Date.parse(membership.until) <= Date.now()) ||
        isConfirmedSession?.(user) !== true ||
        !isCurrentAccountRequest(generation)
      )
        return;
      shogiAppearanceSettings.update(profileId, value);
    },
  };
}
