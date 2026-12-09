import { useEffect, useState } from "react";
import { useAccount } from "../account/useAccount";
import type { tournamentCtaAction } from "./tournamentCta";
import { readTournamentParticipation } from "./tournamentApi";

type EntryStatus = Parameters<typeof tournamentCtaAction>[1];
type Participation = { scope: string; statuses: Partial<Record<number, EntryStatus>> };

export function useTournamentLobbyParticipation(ids: readonly number[]) {
  const { user, loading, error, readSessionRef } = useAccount();
  const guest = !user;
  const identity = user?.profileId ?? user?.username ?? null;
  const canRead = !loading && !error;
  const tournamentIds = ids.toSorted((a, b) => a - b).join(",");
  const scope = JSON.stringify([tournamentIds, identity, readSessionRef]);
  const [participation, setParticipation] = useState<Participation>();
  useEffect(() => {
    if (!canRead || !identity || !tournamentIds) return;
    const eligible = tournamentIds.split(",").map(Number);
    let controller: AbortController | undefined;
    function refresh() {
      controller?.abort();
      if (document.visibilityState !== "visible") return;
      const signal = (controller = new AbortController()).signal;
      setParticipation({ scope, statuses: {} });
      for (const id of eligible) {
        void readTournamentParticipation(id, signal)
          .then(({ entered }) => {
            if (signal.aborted) return;
            setParticipation((previous) => ({
              scope,
              statuses: {
                ...(previous?.scope === scope ? previous.statuses : {}),
                [id]: entered ? "entered" : "not_entered",
              },
            }));
          })
          .catch(() => {
            // 状態を確認できない大会からも詳細へ進めます。
          });
      }
    }
    const timer = window.setTimeout(refresh, 0);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
      controller?.abort();
    };
  }, [canRead, identity, scope, tournamentIds]);

  return {
    guest,
    entryStatus(id: number): EntryStatus {
      if (!canRead) return "unknown";
      if (guest) return "not_entered";
      return participation?.scope === scope ? (participation.statuses[id] ?? "unknown") : "unknown";
    },
  };
}
