import type { MatchKind, RegistrationEntry } from "@tetraboard/protocol";
import type { FunnelEventInput } from "@tetraboard/protocol/funnel-events";

type Common = {
  isTest: boolean;
  game?: string | null;
  browserId?: string | null;
  accountId?: string | null;
};

export type UsageEvent = Common &
  (
    | {
        name: "match_started";
        matchId: string;
        mode: string;
        matchKind: MatchKind;
        humans: number;
        cpus: number;
      }
    | { name: "match_participant"; matchId: string; isGuest: boolean }
    | {
        name: "match_ended";
        matchId: string;
        result: "completed" | "abandoned";
        reason: string;
        durationMs: number;
      }
    | {
        name: "matchmaking";
        operationId: string;
        stage: "accepted" | "matched" | "started" | "cancelled" | "failed" | "retry";
        reason:
          | "cpu_capacity"
          | "ai_unavailable"
          | "connection_timeout"
          | "lease_expired"
          | "invalidated"
          | "cancelled"
          | "unavailable"
          | null;
        rated: boolean;
        waitingMs?: number | null;
        humans?: number | null;
      }
    | {
        name: "registration";
        flowId?: string | null;
        stage:
          | "entry"
          | "oauth_start"
          | "oauth_success"
          | "registered"
          | "existing_login"
          | "profile_complete";
        entry: RegistrationEntry;
      }
    | {
        name: "visit_started";
        page: string;
        referrerClass: string;
        referrerHost?: string | null;
        utmSource?: string | null;
        utmMedium?: string | null;
        utmCampaign?: string | null;
        device: "smartphone" | "tablet" | "pc";
      }
    | { name: "board_preview_viewed" }
    | { name: "client_error"; page: string; kind: string; message: string }
    | FunnelEventInput
    | { name: "guest_created" }
    | {
        name: "room_closed_unstarted";
        roomInstanceId: string;
        waitingMs: number;
        cpus: number;
      }
  );

export type UsageDataPoint = { indexes: string[]; blobs: string[]; doubles: number[] };
const flag = (value: boolean) => (value ? "1" : "0");
const truncate = (value: string, length: number) => Array.from(value).slice(0, length).join("");

type FunnelEvent = Extract<
  UsageEvent,
  { name: FunnelEventInput["name"] | "guest_created" | "room_closed_unstarted" }
>;
type EventFields = {
  id?: string | null;
  details: (string | null | undefined)[];
  doubles: number[];
};

function toDataPoint(event: UsageEvent, { id, details, doubles }: EventFields): UsageDataPoint {
  return {
    indexes: [event.name],
    blobs: [
      event.name,
      flag(event.isTest),
      event.game,
      event.browserId,
      event.accountId,
      id,
      ...details,
    ].map((value) => truncate(value ?? "", 256)),
    doubles,
  };
}

function funnelFields(event: FunnelEvent): EventFields {
  switch (event.name) {
    case "page_viewed":
      return { details: [event.page], doubles: [] };
    case "entry_opened":
    case "entry_submitted":
      return { details: [event.intent], doubles: [] };
    case "room_created":
      return { id: event.roomInstanceId, details: [event.intent], doubles: [event.cpus] };
    case "room_joined":
      return { id: event.roomInstanceId, details: [event.intent], doubles: [] };
    case "entry_failed":
      return { details: [event.intent, event.reason], doubles: [] };
    case "guest_created":
      return { details: [], doubles: [] };
    case "room_closed_unstarted":
      return {
        id: event.roomInstanceId,
        details: [],
        doubles: [event.waitingMs, event.cpus],
      };
    case "local_cpu_match_started":
      return {
        id: event.localMatchId,
        details: [event.entry, event.mode],
        doubles: [event.cpuLevel, event.cpus],
      };
    case "local_cpu_match_ended":
      return {
        id: event.localMatchId,
        details: [event.result, event.reason],
        doubles: [event.cpuLevel, event.rank ?? 0, event.moveCount, event.durationMs],
      };
    case "tournament_cta_viewed":
      return {
        id: String(event.tournamentId),
        details: [event.placement, event.status, event.entryStatus],
        doubles: [],
      };
    case "tournament_cta_clicked":
      return {
        id: String(event.tournamentId),
        details: [event.placement, event.status, event.action],
        doubles: [],
      };
    case "tournament_entered":
      return { id: String(event.tournamentId), details: [event.source], doubles: [] };
    case "tutorial_started":
    case "tutorial_completed":
      return { details: [event.source], doubles: [] };
    case "daily_puzzle_opened":
      return { id: String(event.number), details: [event.source], doubles: [] };
    case "daily_puzzle_started":
    case "daily_puzzle_share_clicked":
      return { id: String(event.number), details: [], doubles: [] };
    case "daily_puzzle_completed":
      return { id: String(event.number), details: [], doubles: [event.clearedCount] };
  }
}

export function usageDataPoint(event: UsageEvent): UsageDataPoint {
  let details: (string | null | undefined)[];
  let doubles: number[] = [];
  let id: string | null | undefined;
  switch (event.name) {
    case "match_started":
      id = event.matchId;
      details = [event.mode, event.matchKind];
      doubles = [event.humans, event.cpus];
      break;
    case "match_participant":
      id = event.matchId;
      details = [flag(event.isGuest)];
      break;
    case "match_ended":
      id = event.matchId;
      details = [event.result, event.reason];
      doubles = [event.durationMs];
      break;
    case "matchmaking":
      id = event.operationId;
      details = [event.stage, event.reason, flag(event.rated)];
      doubles = [event.waitingMs ?? 0, event.humans ?? 0];
      break;
    case "registration":
      id = event.flowId;
      details = [event.stage, event.entry];
      break;
    case "visit_started":
      details = [
        event.page,
        event.referrerClass,
        event.referrerHost,
        event.utmSource,
        event.utmMedium,
        event.utmCampaign,
        event.device,
      ];
      break;
    case "board_preview_viewed":
      details = [];
      break;
    case "client_error":
      details = [event.page, event.kind, truncate(event.message, 200)];
      break;
    default:
      return toDataPoint(event, funnelFields(event));
  }
  return toDataPoint(event, { id, details, doubles });
}
