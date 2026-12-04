import { gameCatalog, gameIds, isGameId, type GameId } from "@tetraboard/protocol/games";
import {
  boardAttachmentSchema,
  boardTextSchema,
  parseBoardPostNumber,
  type BoardAttachment,
} from "@tetraboard/protocol/board-draft";
import {
  roomSocketContract,
  ratedMatchmakingGameIds,
  roomTimeControlSchema,
  type RoomTimeControl,
  type RoomMode,
  type CpuLevel,
} from "@tetraboard/protocol";
import { boardPagePathPattern, isAllBoardPath } from "../../shared/siteNavigation";
import { readBoardAttachmentSearch } from "../board/boardAttachmentSearch";

export const registrationReturnKey = "tetraboard:registration-return";
const lifetimeMs = 60 * 60 * 1000;

export type RegistrationEntryDraft = {
  intent: "create" | "quick" | "join";
  name: string;
  roomCode: string;
  mode: RoomMode;
  cpuLevel?: CpuLevel;
  timeControl?: RoomTimeControl;
  selectedRoomId?: string;
  humanOnly?: boolean;
  threePlayerAttackProhibited?: boolean;
  forbiddenRules?: boolean;
};
export type RegistrationDestination = {
  path: string;
  entry?: RegistrationEntryDraft;
  joinName?: string;
  tournamentEntry?: number;
  boardDraft?:
    | { kind: "post"; text: string; game?: GameId; attachment?: BoardAttachment }
    | { kind: "reply"; text: string };
};
export type RegistrationReturn = RegistrationDestination & {
  createdAt: number;
  oauthStarted: boolean;
};

// OAuthの遷移先はサーバーで固定したまま、復帰先だけをアプリ内に限定する。
export function registrationPath(path: unknown): string | null {
  if (typeof path !== "string") return null;
  if (path === "/" || path === "/supporter" || isAllBoardPath(path)) return path;
  const board = boardPagePathPattern.exec(path);
  if (board) {
    const [, gameId, postNumber] = board;
    return (gameId ? isGameId(gameId) : parseBoardPostNumber(postNumber ?? "") !== null)
      ? path
      : null;
  }
  if (/^\/tournaments\/[1-9]\d*$/.test(path)) {
    const id = Number(path.split("/").at(-1));
    if (Number.isSafeInteger(id)) return path;
  }
  if (gameIds.some((id) => gameCatalog[id].lobbyPath === path)) return path;
  if (ratedMatchmakingGameIds.some((id) => `${gameCatalog[id].lobbyPath}?matchmaking=1` === path))
    return path;
  const match = /^\/rooms\/(\d{5})\?invite=([^&?#]+)$/.exec(path);
  if (!match || !roomSocketContract.query.safeParse({ instanceId: match[2] }).success) return null;
  return path;
}

export function parseRegistrationReturn(
  value: unknown,
  now = Date.now(),
): RegistrationReturn | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const path = registrationPath(record.path);
  if (
    !path ||
    typeof record.createdAt !== "number" ||
    !Number.isFinite(record.createdAt) ||
    record.createdAt > now ||
    now - record.createdAt >= lifetimeMs ||
    typeof record.oauthStarted !== "boolean"
  )
    return null;
  const result: RegistrationReturn = {
    path,
    createdAt: record.createdAt,
    oauthStarted: record.oauthStarted,
  };
  if (record.entry !== undefined) {
    if (!path.startsWith("/games/") || !record.entry || typeof record.entry !== "object")
      return null;
    const entry = record.entry as Record<string, unknown>;
    if (
      typeof entry.intent !== "string" ||
      !["create", "quick", "join"].includes(entry.intent) ||
      typeof entry.name !== "string" ||
      entry.name.length > 100 ||
      typeof entry.roomCode !== "string" ||
      entry.roomCode.length > 100 ||
      (entry.mode !== "singles" && entry.mode !== "doubles") ||
      (entry.cpuLevel !== undefined && entry.cpuLevel !== 1 && entry.cpuLevel !== 2) ||
      (entry.timeControl !== undefined &&
        !roomTimeControlSchema.safeParse(entry.timeControl).success) ||
      (entry.selectedRoomId !== undefined &&
        (typeof entry.selectedRoomId !== "string" || !/^\d{5}$/.test(entry.selectedRoomId))) ||
      (entry.humanOnly !== undefined && typeof entry.humanOnly !== "boolean") ||
      (entry.forbiddenRules !== undefined && typeof entry.forbiddenRules !== "boolean") ||
      (entry.threePlayerAttackProhibited !== undefined &&
        typeof entry.threePlayerAttackProhibited !== "boolean")
    )
      return null;
    result.entry = {
      intent: entry.intent as RegistrationEntryDraft["intent"],
      name: entry.name,
      roomCode: entry.roomCode,
      mode: entry.mode,
      ...(entry.cpuLevel === undefined ? {} : { cpuLevel: entry.cpuLevel as CpuLevel }),
      ...(entry.timeControl === undefined
        ? {}
        : { timeControl: roomTimeControlSchema.parse(entry.timeControl) }),
      ...(entry.selectedRoomId === undefined
        ? {}
        : { selectedRoomId: String(entry.selectedRoomId) }),
      ...(entry.humanOnly === undefined ? {} : { humanOnly: entry.humanOnly as boolean }),
      ...(entry.forbiddenRules === undefined
        ? {}
        : { forbiddenRules: entry.forbiddenRules as boolean }),
      ...(entry.threePlayerAttackProhibited === undefined
        ? {}
        : { threePlayerAttackProhibited: entry.threePlayerAttackProhibited as boolean }),
    };
  }
  if (record.tournamentEntry !== undefined) {
    if (
      typeof record.tournamentEntry !== "number" ||
      !Number.isSafeInteger(record.tournamentEntry) ||
      record.tournamentEntry < 1 ||
      path !== `/tournaments/${record.tournamentEntry}`
    )
      return null;
    result.tournamentEntry = record.tournamentEntry;
  }
  if (record.joinName !== undefined) {
    if (
      !path.startsWith("/rooms/") ||
      typeof record.joinName !== "string" ||
      record.joinName.length > 100
    )
      return null;
    result.joinName = record.joinName;
  }
  if (record.boardDraft !== undefined) {
    const board = boardPagePathPattern.exec(path);
    if (!board || !record.boardDraft || typeof record.boardDraft !== "object") return null;
    const draft = record.boardDraft as Record<string, unknown>;
    const allGames = isAllBoardPath(path);
    const kind = allGames || board[1] ? "post" : "reply";
    const query = path.split("?")[1];
    if (
      draft.kind !== kind ||
      typeof draft.text !== "string" ||
      !boardTextSchema.safeParse(draft.text).success ||
      (query && !readBoardAttachmentSearch(new URLSearchParams(query)))
    )
      return null;
    if (allGames) {
      if (!isGameId(draft.game)) return null;
      const attachment = boardAttachmentSchema.optional().safeParse(draft.attachment);
      if (!attachment.success) return null;
      result.boardDraft = {
        kind: "post",
        text: draft.text,
        game: draft.game,
        ...(attachment.data ? { attachment: attachment.data } : {}),
      };
    } else {
      if (draft.game !== undefined || draft.attachment !== undefined) return null;
      result.boardDraft = { kind, text: draft.text };
    }
  }
  return result;
}

export function readRegistrationReturn(): RegistrationReturn | null {
  try {
    const record = JSON.parse(sessionStorage.getItem(registrationReturnKey) ?? "null") as {
      boardDraft?: unknown;
      createdAt?: unknown;
    } | null;
    const now = Date.now();
    if (
      record?.boardDraft !== undefined &&
      typeof record.createdAt === "number" &&
      now - record.createdAt >= lifetimeMs
    ) {
      clearRegistrationReturn();
      return null;
    }
    return parseRegistrationReturn(record, now);
  } catch {
    return null;
  }
}
export function clearRegistrationReturn(): void {
  try {
    sessionStorage.removeItem(registrationReturnKey);
  } catch {
    /* 登録自体は続行できる。 */
  }
}
export function saveRegistrationReturn(
  destination: RegistrationDestination | RegistrationReturn,
  oauthStarted: boolean,
): boolean {
  clearRegistrationReturn();
  const createdAt =
    destination.boardDraft && "createdAt" in destination ? destination.createdAt : Date.now();
  const value = parseRegistrationReturn({ ...destination, createdAt, oauthStarted });
  if (!value) return false;
  try {
    const serialized = JSON.stringify(value);
    sessionStorage.setItem(registrationReturnKey, serialized);
    return !value.boardDraft || sessionStorage.getItem(registrationReturnKey) === serialized;
  } catch {
    return false;
  }
}

export function registrationReturnFromState(
  state: unknown,
  path: string,
): RegistrationReturn | null {
  if (!state || typeof state !== "object") return null;
  const value = parseRegistrationReturn(
    (state as { registrationReturn?: unknown }).registrationReturn,
  );
  return value?.path === path ? value : null;
}
