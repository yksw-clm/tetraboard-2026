import { useLayoutEffect } from "react";
import type { BoardAppearanceFamily } from "./boardAppearance";
import { usePreparedBoardAppearance } from "./boardAppearanceAssets";
import type { VerifiedBoardAppearance } from "./useBoardAppearanceSettings";
import { useVerifiedBoardAppearance } from "./useVerifiedBoardAppearance";

export default function BoardAppearanceVerification({
  family,
  page,
  standardShogi,
  saved,
  recheckWhileVisible,
  boardMembershipDeadline,
  publish,
}: {
  family: BoardAppearanceFamily;
  page: string;
  recheckWhileVisible: boolean;
  boardMembershipDeadline?: number;
  publish: (settings: VerifiedBoardAppearance) => void;
  standardShogi: boolean;
  saved: string;
}) {
  const {
    profileId,
    expires,
    select,
    assetScope,
    pending: checking,
    canPrepare,
  } = useVerifiedBoardAppearance({ page, recheckWhileVisible, boardMembershipDeadline });
  const prepared = usePreparedBoardAppearance(
    assetScope,
    page,
    family,
    profileId ? saved : "classic",
    standardShogi,
    profileId,
    canPrepare,
  );
  const selected = profileId && prepared ? saved : "classic";
  const shogiSprites = typeof prepared === "object" ? prepared : undefined;
  const assetsPending = prepared === undefined;
  const pending = checking || assetsPending;

  useLayoutEffect(() => {
    publish({
      profileId,
      expires,
      select,
      appearance: { selected, shogiSprites },
      pending,
      checking,
      assetsPending,
    });
  }, [
    profileId,
    expires,
    select,
    selected,
    shogiSprites,
    pending,
    checking,
    assetsPending,
    publish,
  ]);
  return null;
}
