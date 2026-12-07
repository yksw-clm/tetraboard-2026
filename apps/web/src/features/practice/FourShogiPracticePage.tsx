import { Suspense, useLayoutEffect, useState } from "react";
import { useNavigationType } from "react-router";
import { fourShogiPracticePath } from "@tetraboard/protocol/games";
import { AppPageLoading } from "../../shared/ui/AppPageState";
import { lazyBoardAppearanceView } from "../room/lazyBoardAppearanceView";

let openedInDocument = false;
const PracticeView = lazyBoardAppearanceView(
  "four-shogi",
  () => import("./FourShogiPracticeView"),
  () => "practice",
);

export function Component() {
  const navigation = useNavigationType();
  const [resume] = useState(() => {
    const entry = performance.getEntriesByType("navigation")[0] as
      | PerformanceNavigationTiming
      | undefined;
    return (
      !openedInDocument &&
      navigation === "POP" &&
      entry?.type === "reload" &&
      new URL(entry.name).pathname.replace(/\/$/, "") === fourShogiPracticePath
    );
  });
  useLayoutEffect(() => {
    openedInDocument = true;
  }, []);
  return (
    <Suspense
      fallback={<AppPageLoading message="練習対局を読み込んでいます…" theme="four-shogi" />}
    >
      <PracticeView resume={resume} />
    </Suspense>
  );
}
