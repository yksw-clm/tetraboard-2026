import { Suspense, useEffect, useLayoutEffect, useState } from "react";
import { useLocation, useNavigate, useNavigationType } from "react-router";
import { fourShogiPracticePath } from "@tetraboard/protocol/games";
import { AppPageLoading } from "../../shared/ui/AppPageState";
import { lazyBoardAppearanceView } from "../room/lazyBoardAppearanceView";
import { practiceTopEntrySearch } from "./practiceEntry";

let openedInDocument = false;
const PracticeView = lazyBoardAppearanceView(
  "four-shogi",
  () => import("./FourShogiPracticeView"),
  () => "practice",
);

export function Component() {
  const navigation = useNavigationType();
  const navigate = useNavigate();
  const location = useLocation();
  const [entry] = useState<"direct" | "top_button">(() =>
    location.search === practiceTopEntrySearch ? "top_button" : "direct",
  );
  const [resume] = useState(() => {
    const navigationEntry = performance.getEntriesByType("navigation")[0] as
      | PerformanceNavigationTiming
      | undefined;
    return (
      entry === "direct" &&
      !openedInDocument &&
      navigation === "POP" &&
      navigationEntry?.type === "reload" &&
      new URL(navigationEntry.name).pathname.replace(/\/$/, "") === fourShogiPracticePath
    );
  });
  useLayoutEffect(() => {
    openedInDocument = true;
  }, []);
  useEffect(() => {
    if (location.search === practiceTopEntrySearch) {
      void navigate(
        { pathname: location.pathname, hash: location.hash },
        { replace: true, preventScrollReset: true },
      );
    }
  }, [location.hash, location.pathname, location.search, navigate]);
  return (
    <Suspense
      fallback={<AppPageLoading message="練習対局を読み込んでいます…" theme="four-shogi" />}
    >
      <PracticeView resume={resume} entry={entry} />
    </Suspense>
  );
}
