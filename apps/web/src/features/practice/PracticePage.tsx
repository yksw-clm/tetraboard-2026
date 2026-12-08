import { Suspense, useEffect, useLayoutEffect, useState } from "react";
import { Link, useLocation, useNavigate, useNavigationType, useParams } from "react-router";
import { isGameId, practicePath, type GameId } from "@tetraboard/protocol/games";
import { AppPageLoading } from "../../shared/ui/AppPageState";
import { gameThemes } from "../../shared/ui/appTheme";
import { practiceTopEntrySearch } from "./practiceEntry";
import { practiceViews } from "./practiceViews";

let openedInDocument = false;

export function Component() {
  const { gameId } = useParams();
  if (!isGameId(gameId)) {
    return (
      <>
        <p>ページが見つかりません。</p>
        <p>
          <Link to="/">ロビーへ</Link>
        </p>
      </>
    );
  }
  return <PracticePage key={gameId} game={gameId} />;
}

function PracticePage({ game }: { game: GameId }) {
  const navigation = useNavigationType();
  const navigate = useNavigate();
  const location = useLocation();
  const [entry] = useState<"direct" | "top_button">(() =>
    game === "four-shogi" && location.search === practiceTopEntrySearch ? "top_button" : "direct",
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
      new URL(navigationEntry.name).pathname.replace(/\/$/, "") === practicePath(game)
    );
  });
  useLayoutEffect(() => {
    openedInDocument = true;
  }, []);
  useEffect(() => {
    if (entry === "top_button" && location.search === practiceTopEntrySearch) {
      void navigate(
        { pathname: location.pathname, hash: location.hash },
        { replace: true, preventScrollReset: true },
      );
    }
  }, [entry, location.hash, location.pathname, location.search, navigate]);
  const PracticeView = practiceViews[game];
  return (
    <Suspense
      fallback={<AppPageLoading message="練習対局を読み込んでいます…" theme={gameThemes[game]} />}
    >
      <PracticeView resume={resume} entry={entry} />
    </Suspense>
  );
}
