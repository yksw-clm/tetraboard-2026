import {
  createRoomContract,
  getRoomContract,
  joinRoomContract,
  profileInputSchema,
  roomCodeSchema,
  roomTimeControl,
  type RoomError,
  type RoomTimeControl,
  type RoomMode,
  type AvatarPresetId,
} from "@tetraboard/protocol";
import { gameCatalog, type GameId } from "@tetraboard/protocol/games";
import type { EntryFailureReason } from "@tetraboard/protocol/funnel-events";
import { entryHeaders, entryProfile, entrySession, SessionCheckError } from "./entrySession.ts";
import { session } from "./session.svelte.ts";
import type { SessionUser } from "./session.ts";
import { sendFunnelEvent } from "./funnelEvents.ts";
import { readGuestName, saveGuestName } from "./guestName.ts";
import {
  canStoreRoomMembership,
  fetchRoomMembership,
  saveRoomMembershipToken,
} from "./roomMembership.ts";

export type RoomEntryIntent = "join" | "create";
export type Draft = {
  name: string;
  roomCode: string;
  editedRoomName: string | null;
  mode: RoomMode;
  timeControl: RoomTimeControl;
  forbiddenRules: boolean;
  threePlayerAttackProhibited: boolean;
};
export function newDraft(): Draft {
  return {
    name: readGuestName(),
    roomCode: "",
    editedRoomName: null,
    mode: "singles",
    timeControl: roomTimeControl,
    forbiddenRules: true,
    threePlayerAttackProhibited: true,
  };
}
export type Submission = Draft & {
  intent: RoomEntryIntent;
  game: GameId;
  instanceId?: string;
  avatarPresetId?: AvatarPresetId;
  roomName?: string;
};
export function defaultRoomName(
  user: Pick<SessionUser, "isGuest" | "nameCustomized" | "name"> | null,
  nickname: string,
) {
  const host = (entryProfile(user)?.name ?? nickname).trim();
  return host ? host + "の部屋" : "";
}
function creationRequest(input: Submission, name?: string) {
  const { game, roomName, mode, timeControl, threePlayerAttackProhibited, forbiddenRules } = input;
  return createRoomContract.request.safeParse({
    name,
    quickPlay: false,
    ...(roomName ? { roomName } : {}),
    timeControl,
    ...(game !== "four-reversi" ? { game } : {}),
    ...(gameCatalog[game].hasModes ? { mode } : {}),
    ...(game === "four-shogi" ? { threePlayerAttackProhibited } : {}),
    ...(game === "gomoku" ? { forbiddenRules } : {}),
  });
}
class EntryError extends Error {
  constructor(
    message: string,
    readonly reason: EntryFailureReason,
  ) {
    super(message);
  }
}
const invalidName = "ニックネームを1〜10文字で入力してください。";
const invalidCode = "部屋番号は5桁の数字で入力してください。";
const changed =
  "このルームは閉鎖されています。新しい招待リンクを確認するか、ロビーへ戻ってください。";
function entryErrorMessage(error: RoomError, intent: RoomEntryIntent): string {
  switch (error.error) {
    case "account_busy":
      return "大会で対局相手を探しています。大会ページで待機を取り消してから参加してください。";
    case "matchmaking_required":
      return "ランダムマッチの対局にはマッチング画面から参加してください。";
    case "tournament_required":
      return "大会の対局には大会詳細ページからエントリーして参加してください。";
    case "account_seated":
      return "このアカウントは既にルームに参加しています。参加中のタブで遊ぶか、退室してから参加してください。";
    case "consent_required":
      return "利用規約と年齢条件を確認してください。";
    case "profile_required":
      return "プロフィールの初回設定を完了してください。";
    case "room_changed":
      return intent === "join" ? changed : "ルームを作成できませんでした。もう一度お試しください。";
    case "not_found":
      if (intent === "join") return "ルームが見つかりません。";
      return "ルームが見つかりません。番号を確認するか、一覧を更新してください。";
    case "room_full":
      if (intent === "join")
        return "このルームは満室です。観戦するか、空席ができるまでお待ちください。";
      return "このルームは満室です。ほかのルームへの参加や観戦をお試しください。";
    case "room_started":
      if (intent === "join")
        return "このルームの対局は始まっています。対局が終わるまで観戦できます。";
      return "このルームの対局は始まっています。観戦するか、ほかのルームを選んでください。";
    case "invalid_request":
      return "入力内容を確認して、もう一度お試しください。";
    case "rate_limited":
      return "しばらく待ってから、もう一度お試しください。";
    default:
      return intent === "join"
        ? "ルームに参加できませんでした。もう一度お試しください。"
        : "ルームを作成できませんでした。もう一度お試しください。";
  }
}

function assertRoom(room: { id: string; instanceId: string }, input: Submission) {
  if (room.id !== input.roomCode) throw new Error("Unexpected room");
  if (input.instanceId !== undefined && room.instanceId !== input.instanceId)
    throw new EntryError(changed, "room_changed");
}
async function checkExistingSeat(input: Submission, waitCurrent: () => Promise<void>) {
  const { roomCode, instanceId } = input;
  if (instanceId !== undefined) {
    const response = await fetch(
      `/api${getRoomContract.pathFor(roomCode)}?stamps=1&eliminatedHands=1`,
      { method: getRoomContract.method, cache: "no-store" },
    );
    const body = await response.json();
    await waitCurrent();
    if (!response.ok) {
      getRoomContract.error.parse(body);
      throw response;
    }
    assertRoom(getRoomContract.response.parse(body).room, input);
  }
  const membership = await fetchRoomMembership(roomCode, waitCurrent);
  await waitCurrent();
  return membership !== null;
}

export type EntryResult = { message?: string; path?: string; joined?: boolean };
export async function submitRoom(input: Submission, active: () => boolean): Promise<EntryResult> {
  const { intent, game, name, roomCode, instanceId, avatarPresetId, roomName } = input;
  const initial = session.current;
  if (!active() || initial.status === "loading" || initial.status === "error") return {};
  const scope = entrySession(active);
  sendFunnelEvent({ name: "entry_submitted", intent, game });
  try {
    if (intent === "join" && !roomCodeSchema.safeParse(roomCode).success)
      throw new EntryError(invalidCode, "invalid_room_code");
    if (!canStoreRoomMembership())
      throw new EntryError(
        "このタブでは参加情報を保存できません。ブラウザの設定を確認してください。",
        "storage_unavailable",
      );
    const checkDefault = intent === "create" && input.editedRoomName === null;
    let user = null;
    if (
      intent === "join" ||
      checkDefault ||
      initial.status === "signed-in" ||
      !profileInputSchema.shape.name.safeParse(name).success
    ) {
      user = await scope.confirm();
      await scope.waitCurrent();
    }
    if (user && !user.profileCompleted) return {};
    if (intent === "join" && (await checkExistingSeat(input, scope.waitCurrent)))
      return { path: getRoomContract.pathFor(roomCode) };
    await scope.waitCurrent();
    if (checkDefault && roomName !== defaultRoomName(user, name)) return {};
    const entryName = user ? undefined : name;
    const request =
      intent === "join"
        ? joinRoomContract.request.safeParse({ name: entryName, instanceId })
        : creationRequest(input, entryName);
    if (!request.success) throw new EntryError(invalidName, "invalid_name");
    try {
      user = await scope.prepareGuest(user, name, avatarPresetId);
    } catch (error) {
      if (error instanceof SessionCheckError) throw error;
      throw new EntryError(
        error instanceof Error ? error.message : "ゲスト情報を保存できませんでした。",
        "guest_failed",
      );
    }
    await scope.waitCurrent();
    if (intent === "create" && !user.profileCompleted) return {};
    const contract = intent === "join" ? joinRoomContract : createRoomContract;
    const path = intent === "join" ? joinRoomContract.pathFor(roomCode) : createRoomContract.path;
    const response = await fetch(`/api${path}`, {
      method: contract.method,
      headers: entryHeaders,
      body: JSON.stringify(request.data),
    });
    const body = await response.json();
    await scope.waitCurrent();
    if (intent === "join" ? !response.ok : response.status !== 201) {
      const error = contract.error.parse(body);
      throw new EntryError(entryErrorMessage(error, intent), error.error);
    }
    const { room, membership } = contract.response.parse(body);
    if (intent === "join") assertRoom(room, input);
    if (
      (intent === "create" && room.settings.game !== game) ||
      membership.role !== (intent === "join" ? "player" : "host") ||
      !room.players.some((p) => p.id === membership.playerId)
    )
      throw new Error("Membership does not match room");
    if (!saveRoomMembershipToken(room.id, membership.token)) {
      if (intent === "join")
        throw new EntryError(
          "参加情報を保存できませんでした。ブラウザの設定を確認してください。",
          "storage_unavailable",
        );
      throw new Error("Failed to store membership");
    }
    saveGuestName(request.data.name);
    const roomInstanceId = room.instanceId;
    if (intent === "join") sendFunnelEvent({ name: "room_joined", intent, game, roomInstanceId });
    else
      sendFunnelEvent({
        name: "room_created",
        intent,
        game,
        roomInstanceId,
        cpus: room.players.filter((p) => p.kind === "cpu").length,
      });
    return { path: getRoomContract.pathFor(room.id), joined: true };
  } catch (cause) {
    let error = cause;
    try {
      await scope.waitCurrent();
    } catch (check) {
      if (!scope.isCurrent()) return {};
      error = check;
    }
    if (error instanceof SessionCheckError)
      return { message: "通信に失敗しました。もう一度お試しください。" };
    const failure = asEntryError(error, intent);
    sendFunnelEvent({ name: "entry_failed", intent, game, reason: failure.reason });
    return { message: failure.message };
  }
}

function asEntryError(error: unknown, intent: RoomEntryIntent) {
  if (error instanceof EntryError) return error;
  if (error instanceof Response) {
    if (error.status === 404) return new EntryError("ルームが見つかりません。", "not_found");
    if (error.status === 410) return new EntryError(changed, "room_changed");
    if (error.status === 503)
      return new EntryError(
        "本人確認ができませんでした。通信を確認して、もう一度お試しください。",
        "unknown",
      );
  }
  return new EntryError(
    intent === "create"
      ? "ルームを作成できませんでした。通信を確認して、もう一度お試しください。"
      : "ルームに参加できませんでした。通信を確認して、もう一度お試しください。",
    "unknown",
  );
}
