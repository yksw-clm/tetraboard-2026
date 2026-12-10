import { practiceGameForPath, type GameId } from "./games";
import type { RoomMode } from "./rooms";
import type { tournamentGameIds } from "./tournaments";

// 訪問の開始、ページの表示、ブラウザのエラーで共通に使う画面の種類です。
export const usagePageTypes = [
  "general-lobby",
  "lobby",
  "practice",
  "room",
  "replay",
  "setup",
  "login",
  "account",
  "other",
] as const;
export type UsagePageType = (typeof usagePageTypes)[number];

export function usagePageType(path: string): UsagePageType {
  if (practiceGameForPath(path)) return "practice";
  return path === "/"
    ? "general-lobby"
    : path.startsWith("/games/")
      ? "lobby"
      : path.startsWith("/rooms/")
        ? "room"
        : path.startsWith("/account/matches/") || path.startsWith("/matches/")
          ? "replay"
          : path === "/account/setup"
            ? "setup"
            : path === "/login"
              ? "login"
              : path === "/account"
                ? "account"
                : "other";
}

export const roomEntryIntents = ["quick", "create", "join"] as const;
export type RoomEntryIntent = (typeof roomEntryIntents)[number];

// 入室に失敗した理由は、ルームAPIのエラー種別と画面だけで分かる種別に限ります。
export const entryFailureReasons = [
  "invalid_request",
  "not_found",
  "code_unavailable",
  "room_full",
  "account_seated",
  "account_busy",
  "tournament_required",
  "matchmaking_required",
  "profile_required",
  "consent_required",
  "room_started",
  "room_changed",
  "unauthorized",
  "upgrade_required",
  "internal_error",
  "conflict",
  "rate_limited",
  "invalid_room_code",
  "invalid_name",
  "storage_unavailable",
  "session_expired",
  "guest_failed",
  "unknown",
] as const;
export type EntryFailureReason = (typeof entryFailureReasons)[number];

export const localCpuMatchEntries = [
  "direct",
  "lobby",
  "top_button",
  "restart",
  "rematch",
] as const;
export type LocalCpuMatchEntry = (typeof localCpuMatchEntries)[number];
export const localCpuMaxMoveCount = 10_000;
export const localCpuMaxDurationMs = 24 * 60 * 60 * 1000;
export const localCpuCompletionReasons = [
  "finished",
  "checkmate",
  "no_legal_actions",
  "resigned",
] as const;
export const localCpuAbandonmentReasons = ["left", "restart"] as const;

type LocalCpuMatchFields = { game: GameId; localMatchId: string; cpuLevel: 1 | 2 };

export const tournamentCtaPlacements = ["room_result", "practice_result", "general_lobby"] as const;
export type TournamentCtaPlacement = (typeof tournamentCtaPlacements)[number];
export const tournamentCtaStatuses = ["upcoming", "active"] as const;
export const tournamentCtaEntryStatuses = ["entered", "not_entered", "unknown"] as const;
export const tournamentCtaActions = ["entry", "join", "detail"] as const;
export const tournamentEntrySources = [...tournamentCtaPlacements, "lobby", "detail"] as const;
export type TournamentEntrySource = (typeof tournamentEntrySources)[number];

type TournamentEventFields = { game: (typeof tournamentGameIds)[number]; tournamentId: number };
type TournamentCtaFields = TournamentEventFields & {
  placement: TournamentCtaPlacement;
  status: (typeof tournamentCtaStatuses)[number];
};

/** 画面から共通の送り先に送る計測イベントです。 */
export type FunnelEventInput =
  | { name: "page_viewed"; page: UsagePageType; game: GameId | null }
  | { name: "entry_opened"; intent: RoomEntryIntent; game: GameId }
  | { name: "entry_submitted"; intent: RoomEntryIntent; game: GameId }
  | {
      name: "room_created";
      intent: Exclude<RoomEntryIntent, "join">;
      game: GameId;
      roomInstanceId: string;
      cpus: number;
    }
  | { name: "room_joined"; intent: "join"; game: GameId; roomInstanceId: string }
  | { name: "entry_failed"; intent: RoomEntryIntent; game: GameId; reason: EntryFailureReason }
  | (LocalCpuMatchFields & {
      name: "local_cpu_match_started";
      entry: LocalCpuMatchEntry;
      mode: RoomMode;
      cpus: 1 | 3;
    })
  | (LocalCpuMatchFields & {
      name: "local_cpu_match_ended";
      moveCount: number;
      durationMs: number;
    } & (
        | { result: "completed"; reason: (typeof localCpuCompletionReasons)[number]; rank: number }
        | { result: "abandoned"; reason: (typeof localCpuAbandonmentReasons)[number]; rank: null }
      ))
  | (TournamentCtaFields & {
      name: "tournament_cta_viewed";
      entryStatus: (typeof tournamentCtaEntryStatuses)[number];
    })
  | (TournamentCtaFields & {
      name: "tournament_cta_clicked";
      action: (typeof tournamentCtaActions)[number];
    })
  | (TournamentEventFields & { name: "tournament_entered"; source: TournamentEntrySource })
  | {
      name: "tutorial_started" | "tutorial_completed";
      game: "four-shogi";
      source: "auto" | "button";
    }
  | { name: "daily_puzzle_opened"; number: number; source: "share" | "direct" }
  | { name: "daily_puzzle_started"; number: number; game: GameId }
  | { name: "daily_puzzle_completed"; number: number; clearedCount: number }
  | { name: "daily_puzzle_share_clicked"; number: number };

/** KPI のテスト判定から外す、段階の計測だけのイベントです（サーバーで記録するものを含む）。 */
export const funnelEventNames = [
  "page_viewed",
  "entry_opened",
  "entry_submitted",
  "room_created",
  "room_joined",
  "entry_failed",
  "guest_created",
  "room_closed_unstarted",
  "local_cpu_match_started",
  "local_cpu_match_ended",
  "tournament_cta_viewed",
  "tournament_cta_clicked",
  "tournament_entered",
  "tutorial_started",
  "tutorial_completed",
  "daily_puzzle_opened",
  "daily_puzzle_started",
  "daily_puzzle_completed",
  "daily_puzzle_share_clicked",
] as const satisfies readonly string[];

const funnelPath = "/funnel-events";
export const funnelEventContract = {
  method: "POST",
  path: funnelPath,
  url: `/api${funnelPath}`,
  maxBodyBytes: 512,
} as const;
