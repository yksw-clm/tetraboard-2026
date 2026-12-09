import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { nextTournaments, getTournamentSettings } from "@tetraboard/protocol";
import type { TournamentCtaTarget } from "@tetraboard/protocol";
import type { TournamentCtaPlacement } from "@tetraboard/protocol/funnel-events";
import type { GameId } from "@tetraboard/protocol/games";
import { sendFunnelEvent } from "../../shared/funnelEvents";
import { appThemeClasses, gameThemes } from "../../shared/ui/appTheme";
import { AppButton } from "../../shared/ui/AppButton";
import { AppIcon } from "../../shared/ui/AppIcon";
import { useAccount } from "../account/useAccount";
import { tournamentCtaAction, tournamentCtaDetails, tournamentEntryState } from "./tournamentCta";
import { readTournamentParticipation } from "./tournamentApi";
import { readLobbyTournaments } from "./tournamentLobbyApi";
import { TournamentStatus } from "./TournamentStatus";

type Props = {
  game: GameId;
  placement: Exclude<TournamentCtaPlacement, "general_lobby">;
  leaveForTournament?: (path: string, state: ReturnType<typeof tournamentEntryState>) => void;
  busy?: boolean;
};
type EntryStatus = Parameters<typeof tournamentCtaAction>[1];
type CardData = {
  tournament: TournamentCtaTarget;
  now: number;
  entryStatus: EntryStatus;
  guest: boolean;
  identity: string | null;
};

export default function ResultTournamentCard({ game, placement, leaveForTournament, busy }: Props) {
  const account = useAccount();
  const navigate = useNavigate();
  const identity = account.user?.profileId ?? account.user?.username ?? null;
  const [data, setData] = useState<CardData | null>(null);
  const viewed = useRef(false);
  const readEntry = useEffectEvent(async (id: number, signal: AbortSignal) => {
    const guest = !account.user;
    let entryStatus: EntryStatus = "unknown";
    if (!account.loading && !account.error) {
      if (guest) entryStatus = "not_entered";
      else {
        try {
          const participation = await readTournamentParticipation(id, signal);
          entryStatus = participation.entered ? "entered" : "not_entered";
        } catch {
          // 本人の状態が分からなくても大会詳細へ進めます。
        }
      }
    }
    return { identity, guest, entryStatus };
  });
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const timer = window.setTimeout(async () => {
      try {
        const sections = await readLobbyTournaments(game, signal);
        const tournament = nextTournaments(sections).find(
          (candidate) => getTournamentSettings(candidate).game === game,
        );
        if (signal.aborted || !tournament) return;
        const entry = await readEntry(tournament.id, signal);
        if (!signal.aborted) setData({ tournament, now: sections.serverTimeMs, ...entry });
      } catch {
        // 対局結果は大会の取得に失敗した場合も表示します。
      }
    }, 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [game]);

  const entryStatus =
    data && data.identity === identity && !account.loading && !account.error
      ? data.entryStatus
      : "unknown";
  const tournament = data?.tournament;
  useEffect(() => {
    if (viewed.current || !tournament) return;
    viewed.current = true;
    sendFunnelEvent({
      name: "tournament_cta_viewed",
      tournamentId: tournament.id,
      game: getTournamentSettings(tournament).game,
      placement,
      status: tournament.status,
      entryStatus,
    });
  }, [tournament, placement, entryStatus]);

  if (!data || !tournament) return null;
  const action = tournamentCtaAction(tournament.status, entryStatus, data.guest);
  const tournamentGame = getTournamentSettings(tournament).game;
  const active = tournament.status === "active";
  const openTournament = () => {
    sendFunnelEvent({
      name: "tournament_cta_clicked",
      tournamentId: tournament.id,
      game: tournamentGame,
      placement,
      status: tournament.status,
      action: action.kind,
    });
    const path = `/tournaments/${tournament.id}`;
    const state = tournamentEntryState(placement, action.kind);
    if (active && leaveForTournament) leaveForTournament(path, state);
    else void navigate(path, { state });
  };

  return (
    <article
      aria-label={active ? "開催中の大会" : "次の大会"}
      className={`${appThemeClasses[gameThemes[tournamentGame]]} flex flex-wrap items-center gap-x-3 gap-y-2 rounded-control border border-solid border-line bg-surface-muted/60 px-3 py-2.5 ${placement === "room_result" ? "mt-3" : ""}`}
    >
      <AppIcon name="trophy" className="size-5 shrink-0 text-brand" />
      <div className="min-w-0 flex-1 basis-40">
        <div className="flex flex-wrap items-center gap-x-2 text-[11px] font-bold text-brand">
          {active ? <TournamentStatus stage="active" game={tournamentGame} /> : "次の大会"}
          {entryStatus === "entered" && <span className="text-muted">エントリー済み</span>}
        </div>
        <p className="text-sm font-bold break-words">{tournament.name}</p>
        <p className="text-xs text-muted">{tournamentCtaDetails(tournament, data.now)}</p>
      </div>
      <AppButton
        size="compact"
        appearance={action.kind === "detail" ? "quiet" : "secondary"}
        className="min-h-11 [@media(max-width:400px)]:w-full"
        isDisabled={busy}
        onPress={openTournament}
      >
        {action.label}
      </AppButton>
    </article>
  );
}
