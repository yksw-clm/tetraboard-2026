import type { MatchKind } from "@tetraboard/protocol";
export type AnalyticsIdentity = {
  visitorId: string | null;
  accountId: string | null;
  isTest: boolean;
  isGuest?: boolean;
};
export type AnalyticsMatch = {
  id: string;
  game: string;
  mode: string;
  startedAtMs: number;
  endedAtMs: number | null;
  status: "playing" | "completed" | "abandoned";
  cpuCount: number;
  matchKind?: MatchKind;
  humanCount?: number;
  participants: (AnalyticsIdentity & {
    playerId: string;
    search?: { operationId: string; joinedAtMs: number };
  })[];
};
// 進行中の局と席を引き継ぐため、保存キーは既存の名前を保ちます。
export const analyticsActiveKey = "analytics-active";
export const analyticsPlayerKey = (id: string) => `analytics-player:${id}`;
// 利用者が作ったルームの待ち始め。対局が始まったら消し、残ったまま閉じたら未開始として記録します。
export const analyticsWaitingRoomKey = "analytics-waiting-room";
export type AnalyticsWaitingRoom = { openedAtMs: number; isTest: boolean };
