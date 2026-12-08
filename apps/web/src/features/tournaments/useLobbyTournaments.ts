import { useCallback, useEffect, useEffectEvent, useState } from "react";
import type { TournamentLobbySections } from "@tetraboard/protocol";
import type { GameId } from "@tetraboard/protocol/games";
import { keepFetchedValue } from "../../shared/fetchStore";
import { useStableState } from "../../shared/useStableState";
import { useAccount } from "../account/useAccount";
import { readTournamentParticipation } from "./tournamentApi";
import { readLobbyTournaments, sameTournamentSections } from "./tournamentLobbyApi";
import { tournamentRemainingMinutes } from "./tournamentPresentation";
import type { MobileLobbyTournaments } from "./useMobileLobbyTournaments";

type Participation = { entered: boolean; ready: boolean; error: string | null };
const unknownParticipation: Participation = { entered: false, ready: false, error: null };

export function useLobbyTournaments(game: GameId, mobileLobby?: MobileLobbyTournaments) {
  const account = useAccount();
  const identity = account.user?.profileCompleted
    ? (account.user.profileId ?? account.user.username)
    : null;
  const authAvailable = !account.loading && !account.error;
  const scope = JSON.stringify([game, identity, authAvailable, account.readSessionRef]);
  const [publicState, setPublicState] = useStableState<{
    game: GameId;
    data: TournamentLobbySections | null;
    error: string | null;
  }>({ game, data: null, error: null });
  const [participations, setParticipations] = useStableState<{
    scope: string;
    entries: Record<number, Participation>;
  }>({ scope, entries: {} });
  const [revision, setRevision] = useState(0);
  const retry = useCallback(() => setRevision((value) => value + 1), []);
  const participationIds = useEffectEvent((data: TournamentLobbySections) =>
    mobileLobby
      ? [...mobileLobby.active, ...mobileLobby.upcoming].map(({ id }) => id)
      : [...data.current, ...data.upcoming]
          .filter(({ status }) => status === "active" || status === "upcoming")
          .map(({ id }) => id),
  );

  useEffect(() => {
    let request: AbortController | null = null;
    let disposed = false;
    async function load() {
      if (disposed || request || document.visibilityState !== "visible") return;
      const controller = new AbortController();
      request = controller;
      try {
        const data = await readLobbyTournaments(game, controller.signal);
        if (disposed || controller.signal.aborted) return;
        // 本人状態を待たずに、大会名・人数・状態を先に表示します。
        setPublicState((previous) => {
          const prior = previous.data;
          if (
            previous.game === game &&
            !previous.error &&
            prior &&
            sameTournamentSections(prior, data) &&
            data.current.every(
              (tournament) =>
                tournament.status !== "active" ||
                tournamentRemainingMinutes(tournament, prior.serverTimeMs) ===
                  tournamentRemainingMinutes(tournament, data.serverTimeMs),
            )
          )
            return previous;
          return { game, data, error: null };
        });
        if (identity && authAvailable) {
          const eligible = participationIds(data);
          setParticipations((previous) =>
            keepFetchedValue(previous, {
              scope,
              entries: Object.fromEntries(
                eligible.map((id) => [
                  id,
                  previous.scope === scope
                    ? (previous.entries[id] ?? unknownParticipation)
                    : unknownParticipation,
                ]),
              ),
            }),
          );
          await Promise.all(
            eligible.map(async (id) => {
              try {
                const participation = await readTournamentParticipation(id, controller.signal);
                if (disposed || controller.signal.aborted) return;
                updateParticipation(id, {
                  entered: participation.entered,
                  ready: true,
                  error: null,
                });
              } catch {
                if (disposed || controller.signal.aborted) return;
                updateParticipation(id, { error: "参加状態を確認できませんでした。" });
              }
            }),
          );
        } else setParticipations((previous) => keepFetchedValue(previous, { scope, entries: {} }));
      } catch {
        if (!disposed && !controller.signal.aborted)
          setPublicState((previous) =>
            keepFetchedValue(previous, {
              game,
              data: previous.game === game ? previous.data : null,
              error: "大会の情報を取得できませんでした。",
            }),
          );
      } finally {
        if (request === controller) request = null;
      }
    }
    function updateParticipation(id: number, update: Partial<Participation>) {
      setParticipations((previous) => {
        const prior = previous.entries[id] ?? unknownParticipation;
        const next = keepFetchedValue(prior, { ...prior, ...update });
        return next === prior ? previous : { scope, entries: { ...previous.entries, [id]: next } };
      });
    }
    const timeout = window.setTimeout(() => void load(), 0);
    const interval = window.setInterval(() => void load(), 5000);
    const visibility = () => {
      if (document.visibilityState === "visible") void load();
      else {
        request?.abort();
        request = null;
      }
    };
    document.addEventListener("visibilitychange", visibility);
    return () => {
      disposed = true;
      request?.abort();
      window.clearTimeout(timeout);
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [game, identity, authAvailable, scope, revision, setPublicState, setParticipations]);

  const publicData = publicState.game === game ? publicState.data : null;
  const error = publicState.game === game ? publicState.error : null;
  return {
    current: publicData?.current ?? [],
    upcoming: publicData?.upcoming ?? [],
    serverTimeMs: publicData?.serverTimeMs ?? 0,
    error,
    isInitialLoading: !publicData && !error,
    retry,
    participation: (id: number): Participation =>
      identity
        ? participations.scope === scope
          ? (participations.entries[id] ?? unknownParticipation)
          : unknownParticipation
        : { entered: false, ready: true, error: null },
    authUnavailable: !authAvailable,
  };
}
