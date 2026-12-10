import { useEffect, useState } from "react";
import { fetchDailyPuzzle } from "./dailyPuzzleApi";

type Today = Awaited<ReturnType<typeof fetchDailyPuzzle>>;

export function useTodayPuzzle(enabled = true, identity: string | null = null) {
  const [loaded, setLoaded] = useState<{ identity: string | null; today: Today }>();
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void fetchDailyPuzzle("today", controller.signal)
      .then((response) => {
        if (!controller.signal.aborted) setLoaded({ identity, today: response });
      })
      .catch(() => {});
    return () => controller.abort();
  }, [enabled, identity]);
  return enabled && loaded?.identity === identity ? loaded.today : null;
}
