import { useCallback, useSyncExternalStore } from "react";
import { useAccount } from "../features/account/useAccount";
import {
  accountRequestGeneration,
  isCurrentAccountRequest,
} from "../features/account/accountRequestScope";
import { useActiveSupporterMembership } from "../features/supporter/useActiveSupporterMembership";
import type { BoardAppearanceFamily } from "./boardAppearance";
import { boardAppearanceSettings } from "./boardAppearanceSettings";

const classic = () => "classic";

export function useSavedBoardAppearance(
  profileId: string | null,
  family: BoardAppearanceFamily,
): string {
  return useSyncExternalStore(
    boardAppearanceSettings.subscribe,
    () => boardAppearanceSettings.getSnapshot(profileId, family),
    classic,
  );
}

export function useVerifiedBoardAppearance({
  page,
  recheckWhileVisible,
}: {
  page?: string;
  recheckWhileVisible: boolean;
}) {
  const { user, generation = accountRequestGeneration(), isConfirmedSession } = useAccount();
  const membership = useActiveSupporterMembership({
    page,
    recheckWhileVisible: recheckWhileVisible && Boolean(user?.profileId),
  });
  const profileId = membership ? (user?.profileId ?? null) : null;
  const expires = membership?.until ? Date.parse(membership.until) : Infinity;
  const select = useCallback(
    (family: BoardAppearanceFamily, value: string) => {
      if (
        !profileId ||
        expires <= Date.now() ||
        isConfirmedSession?.(user) !== true ||
        !isCurrentAccountRequest(generation)
      )
        return;
      boardAppearanceSettings.update(profileId, family, value);
    },
    [profileId, expires, isConfirmedSession, user, generation],
  );
  return { profileId, expires, select };
}
