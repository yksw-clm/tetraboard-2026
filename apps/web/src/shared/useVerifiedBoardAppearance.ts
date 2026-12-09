import { useCallback } from "react";
import { useAccount } from "../features/account/useAccount";
import {
  accountRequestGeneration,
  isCurrentAccountRequest,
} from "../features/account/accountRequestScope";
import { useSupporterMembershipCheck } from "../features/supporter/useActiveSupporterMembership";
import type { BoardAppearanceFamily } from "./boardAppearance";
import { boardAppearanceSettings } from "./boardAppearanceSettings";

export function useVerifiedBoardAppearance({
  page,
  recheckWhileVisible,
  boardMembershipDeadline,
}: {
  page?: string;
  recheckWhileVisible: boolean;
  boardMembershipDeadline?: number;
}) {
  const {
    user,
    generation = accountRequestGeneration(),
    isConfirmedSession,
    supporterSession,
  } = useAccount();
  const { snapshot, canPrepare } = useSupporterMembershipCheck({
    page,
    recheckWhileVisible: recheckWhileVisible && Boolean(user?.profileId),
    boardMembershipDeadline,
  });
  const profileId = snapshot ? (user?.profileId ?? null) : null;
  const expires = snapshot?.expires ?? Infinity;
  const select = useCallback(
    (family: BoardAppearanceFamily, value: string) => {
      if (
        !profileId ||
        expires <= Date.now() ||
        !canPrepare() ||
        isConfirmedSession?.(user) !== true ||
        !isCurrentAccountRequest(generation)
      )
        return;
      boardAppearanceSettings.update(profileId, family, value);
    },
    [profileId, expires, canPrepare, isConfirmedSession, user, generation],
  );
  return {
    profileId,
    expires,
    select,
    pending: snapshot === undefined,
    assetScope: profileId ? (supporterSession ?? user) : null,
    canPrepare,
  };
}
