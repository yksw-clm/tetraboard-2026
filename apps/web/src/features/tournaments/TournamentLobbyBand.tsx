import { useEffect, useEffectEvent, useRef, type RefObject } from "react";
import {
  getTournamentSettings,
  nextTournaments,
  type TournamentCtaTarget,
  type TournamentLobbySections,
} from "@tetraboard/protocol";
import { gameCatalog } from "@tetraboard/protocol/games";
import { sendFunnelEvent } from "../../shared/funnelEvents";
import { AppButtonLink } from "../../shared/ui/AppButton";
import { appThemeClasses, gameThemes } from "../../shared/ui/appTheme";
import { LobbyBoardPreview } from "../lobby/LobbyBoardPreview";
import { tournamentCtaAction, tournamentCtaDetails, tournamentEntryState } from "./tournamentCta";
import { TournamentStatus } from "./TournamentStatus";
import { useTournamentLobbyParticipation } from "./useTournamentLobbyParticipation";

type EntryStatus = Parameters<typeof tournamentCtaAction>[1];
const placement = "general_lobby";

function TournamentLobbyCard({
  tournament,
  now,
  entryStatus,
  guest,
  viewed,
}: {
  tournament: TournamentCtaTarget;
  now: number;
  entryStatus: EntryStatus;
  guest: boolean;
  viewed: RefObject<Set<number>>;
}) {
  const card = useRef<HTMLElement>(null);
  const { id, status } = tournament;
  const { game } = getTournamentSettings(tournament);
  const action = tournamentCtaAction(status, entryStatus, guest);
  const markViewed = useEffectEvent(() => {
    viewed.current.add(id);
    sendFunnelEvent({
      name: "tournament_cta_viewed",
      tournamentId: id,
      game,
      placement,
      status,
      entryStatus,
    });
  });
  useEffect(() => {
    const element = card.current;
    if (!element || viewed.current.has(id) || typeof window.IntersectionObserver !== "function")
      return;
    const observer = new window.IntersectionObserver((entries) => {
      if (document.visibilityState !== "visible" || viewed.current.has(id)) return;
      if (
        !entries.some(
          ({ isIntersecting, intersectionRatio }) => isIntersecting && intersectionRatio > 0,
        )
      )
        return;
      markViewed();
      observer.disconnect();
    });
    function observeWhileVisible() {
      observer.disconnect();
      if (document.visibilityState === "visible" && !viewed.current.has(id) && element)
        observer.observe(element);
    }
    observeWhileVisible();
    document.addEventListener("visibilitychange", observeWhileVisible);
    return () => {
      document.removeEventListener("visibilitychange", observeWhileVisible);
      observer.disconnect();
    };
  }, [id, viewed]);

  return (
    <article
      ref={card}
      className={`${appThemeClasses[gameThemes[game]]} flex flex-wrap items-center gap-x-3 gap-y-2 rounded-panel border border-solid border-line bg-white px-4 py-3 shadow-panel`}
    >
      <div className="flex size-11 shrink-0 items-center justify-center rounded-control bg-surface-muted">
        <LobbyBoardPreview game={game} compact className="!w-9 !rotate-0 !shadow-none" />
      </div>
      <div className="min-w-0 flex-1 basis-40">
        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-brand">
          <span>{gameCatalog[game].name}</span>
          {status === "active" ? <TournamentStatus stage="active" game={game} /> : "次の大会"}
          {entryStatus === "entered" && <span className="text-muted">エントリー済み</span>}
        </div>
        <h2 className="text-sm font-bold break-words">{tournament.name}</h2>
        <p className="text-xs text-muted">{tournamentCtaDetails(tournament, now)}</p>
      </div>
      <AppButtonLink
        to={`/tournaments/${id}`}
        state={tournamentEntryState(placement, action.kind)}
        appearance="primary"
        size="compact"
        className="min-h-11 whitespace-normal text-center"
        onClick={() =>
          sendFunnelEvent({
            name: "tournament_cta_clicked",
            tournamentId: id,
            game,
            placement,
            status,
            action: action.kind,
          })
        }
      >
        {action.label}
      </AppButtonLink>
    </article>
  );
}

export default function TournamentLobbyBand({
  sections,
  now,
  viewed,
}: {
  sections: TournamentLobbySections;
  now: number;
  viewed: RefObject<Set<number>>;
}) {
  const tournaments = nextTournaments(sections, now);
  const { guest, entryStatus } = useTournamentLobbyParticipation(tournaments.map(({ id }) => id));
  if (!tournaments.length) return null;
  return (
    <section
      aria-label={tournaments.every(({ status }) => status === "active") ? "開催中の大会" : "大会"}
      className="grid gap-2 [@media(min-width:768px)]:grid-cols-2"
    >
      {tournaments.map((tournament) => (
        <TournamentLobbyCard
          key={tournament.id}
          tournament={tournament}
          now={now}
          guest={guest}
          entryStatus={entryStatus(tournament.id)}
          viewed={viewed}
        />
      ))}
    </section>
  );
}
