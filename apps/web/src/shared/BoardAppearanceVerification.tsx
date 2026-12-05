import { useEffect, useLayoutEffect, useState } from "react";
import type { BoardAppearanceFamily } from "./boardAppearance";
import { loadReversiAppearanceStyles } from "./reversiAppearance";
import type { VerifiedBoardAppearance } from "./useBoardAppearanceSettings";
import { useSavedBoardAppearance, useVerifiedBoardAppearance } from "./useVerifiedBoardAppearance";

export default function BoardAppearanceVerification({
  family,
  page,
  recheckWhileVisible,
  publish,
}: {
  family: BoardAppearanceFamily;
  page: string;
  recheckWhileVisible: boolean;
  publish: (settings: VerifiedBoardAppearance | undefined) => void;
}) {
  const { profileId, expires, select } = useVerifiedBoardAppearance({ page, recheckWhileVisible });
  const saved = useSavedBoardAppearance(profileId, family);
  const needsStyles = family === "reversi" && saved !== "classic";
  const [stylesReady, setStylesReady] = useState(false);

  useEffect(() => {
    if (!needsStyles || stylesReady) return;
    let current = true;
    void loadReversiAppearanceStyles().then((ready) => {
      if (current && ready) setStylesReady(true);
    });
    return () => {
      current = false;
    };
  }, [needsStyles, stylesReady]);

  const selected = needsStyles && !stylesReady ? "classic" : saved;
  useLayoutEffect(() => {
    publish(profileId ? { profileId, expires, select, selected } : undefined);
  }, [profileId, expires, select, selected, publish]);
  return null;
}
