import { fourShogiPracticePath, type GameId } from "./games";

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
  if (path.replace(/\/$/, "") === fourShogiPracticePath) return "practice";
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

/** 画面から送る、最初の1局までの段階のイベントです。 */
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
  | { name: "entry_failed"; intent: RoomEntryIntent; game: GameId; reason: EntryFailureReason };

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
] as const satisfies readonly string[];

const funnelPath = "/funnel-events";
export const funnelEventContract = {
  method: "POST",
  path: funnelPath,
  url: `/api${funnelPath}`,
  maxBodyBytes: 512,
} as const;
