import { Suspense, useLayoutEffect, useState } from "react";
import { Link, useLocation, useNavigationType, useParams } from "react-router";
import { isGameId, practicePath, type GameId } from "@tetraboard/protocol/games";
import { AppPageLoading } from "../../shared/ui/AppPageState";
import { gameThemes } from "../../shared/ui/appTheme";
import { readLobbyPracticeEntry } from "./practicePreferences";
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
  const location = useLocation();
  const [lobbyEntry] = useState(() =>
    navigation === "PUSH" ? readLobbyPracticeEntry(game, location.state) : null,
  );
  const [resume] = useState(() => {
    const navigationEntry = performance.getEntriesByType("navigation")[0] as
      | PerformanceNavigationTiming
      | undefined;
    return (
      !openedInDocument &&
      navigation === "POP" &&
      navigationEntry?.type === "reload" &&
      new URL(navigationEntry.name).pathname.replace(/\/$/, "") === practicePath(game)
    );
  });
  useLayoutEffect(() => {
    openedInDocument = true;
  }, []);
  const PracticeView = practiceViews[game];
  return (
    <Suspense
      fallback={<AppPageLoading message="練習対局を読み込んでいます…" theme={gameThemes[game]} />}
    >
      <PracticeView resume={resume} {...lobbyEntry} />
    </Suspense>
  );
}
