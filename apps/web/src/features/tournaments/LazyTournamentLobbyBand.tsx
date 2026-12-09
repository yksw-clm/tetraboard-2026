import { lazy, Suspense, useRef } from "react";
import { useActiveTournaments } from "./useActiveTournaments";

const TournamentLobbyBand = lazy(() =>
  import("./TournamentLobbyBand").catch(() => ({ default: () => null })),
);

export function LazyTournamentLobbyBand() {
  const { sections, tournaments, serverNowMs } = useActiveTournaments();
  const viewed = useRef(new Set<number>());
  if (
    !sections ||
    (!tournaments.length && !sections.upcoming.some(({ startsAtMs }) => serverNowMs < startsAtMs))
  )
    return null;
  return (
    <Suspense fallback={null}>
      <TournamentLobbyBand sections={sections} now={serverNowMs} viewed={viewed} />
    </Suspense>
  );
}
