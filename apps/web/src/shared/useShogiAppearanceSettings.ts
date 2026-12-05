import { createContext, useSyncExternalStore } from "react";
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

export const ShogiAppearanceSettingsContext = createContext<AppearanceSettings | null>(null);
const classic = () => "classic" as const;

export function useShogiAppearanceSettings(page?: string): AppearanceSettings {
  const { user, generation = accountRequestGeneration(), isConfirmedSession } = useAccount();
  const membership = useActiveSupporterMembership(page);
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
