import { prepareRoomGuest } from "../account/guestAccount";
import { legalVersion } from "@tetraboard/protocol/legal-consent";
import { createRoomRequests } from "./createRoomRequests";
import { defaultGameId, type GameId } from "@tetraboard/protocol/games";
import { useAccount } from "../account/useAccount";
import { getRoomEntryProfile } from "../account/roomEntryProfile";
import { createRoomEntryScope } from "../account/accountApi";
import {
  createRoomContract,
  roomTimeControl,
  type RoomTimeControl,
  getRoomContract,
  profileInputSchema,
  roomCodeSchema,
  type AccountProfile,
  type RoomError,
  type RoomMode,
  type CpuLevel,
  type AvatarPresetId,
} from "@tetraboard/protocol";
import { useRef, useState } from "react";
import { useNavigate } from "react-router";
import {
  canStoreRoomMembership,
  readRoomMembershipToken,
  saveRoomMembershipToken,
} from "../../shared/roomMembership";
import { saveRoomEntryHandoff, splitRoomEntryResponse } from "../../shared/roomEntryHandoff";
import { useFriendRoomEntry, type FriendRoomSubmission } from "./useFriendRoomEntry";

import { joinRoom, roomEntryErrorMessage, RoomEntryError } from "../../shared/roomAccess";
import { useRegistrationRestore } from "../account/useRegistrationRestore";
import { roomSounds, useSoundEffects } from "../../shared/soundEffects";
import { readGuestName, saveGuestName } from "../../shared/guestName";
import { createRoomShareIntent, consumeRoomShareIntent } from "../room/roomShareIntent";
import { useRoomEntryVisit } from "../../shared/useRoomEntryVisit";
import { sendFunnelEvent } from "../../shared/funnelEvents";
import type { EntryFailureReason, RoomEntryIntent } from "@tetraboard/protocol/funnel-events";

function entryFailureReason(error: unknown): EntryFailureReason {
  if (error instanceof RoomEntryError) return error.reason;
  if (error instanceof Response && error.status === 404) return "not_found";
  if (error instanceof Response && error.status === 410) return "room_changed";
  return "unknown";
}

export type { RoomEntryIntent };

function defaultRoomName(user: AccountProfile | null, nickname: string): string {
  const hostName = (getRoomEntryProfile(user)?.name ?? nickname).trim();
  return hostName ? `${hostName}の部屋` : "";
}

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
    case "not_found":
      return "ルームが見つかりません。番号を確認するか、一覧を更新してください。";
    case "room_full":
      return "このルームは満室です。ほかのルームへの参加や観戦をお試しください。";
    case "room_started":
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

export function useRoomEntry(game: GameId = defaultGameId) {
  useSoundEffects();
  const navigate = useNavigate();
  const visit = useRoomEntryVisit();
  const account = useAccount();
  const restored = useRegistrationRestore();
  const [name, setName] = useState(() => restored?.entry?.name ?? readGuestName());
  const [editedRoomName, setEditedRoomName] = useState<string | null>(null);
  const [roomCode, setRoomCode] = useState(restored?.entry?.roomCode ?? "");
  const [timeControl, setTimeControl] = useState<RoomTimeControl>(
    restored?.entry?.timeControl ?? roomTimeControl,
  );
  const [mode, setMode] = useState<RoomMode>(restored?.entry?.mode ?? "singles");
  const [forbiddenRules, setForbiddenRules] = useState(restored?.entry?.forbiddenRules ?? true);
  const [cpuLevel, setCpuLevel] = useState<CpuLevel>(restored?.entry?.cpuLevel ?? 1);
  const [threePlayerAttackProhibited, setThreePlayerAttackProhibited] = useState(
    restored?.entry?.threePlayerAttackProhibited ?? true,
  );
  const [isSubmitting, setIsSubmitting] = useState<RoomEntryIntent | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [entryFromResult, setEntryFromResult] = useState(false);
  const submitting = useRef(false);

  async function submitRoom(
    intent: RoomEntryIntent,
    selectedRoomCode = roomCode,
    instanceId?: string,
    avatarPresetId?: AvatarPresetId,
    roomName?: string,
    friendRoom?: FriendRoomSubmission,
  ): Promise<void> {
    const entryVisit = visit.current;
    if (!entryVisit || submitting.current || account.loading || account.error) return;
    if (
      friendRoom &&
      (!friendRoom.profileId || friendRoom.legalVersion !== legalVersion || !friendRoom.isCurrent())
    )
      return;
    const contract = createRoomContract;

    setMessage(null);
    setEntryFromResult(friendRoom !== undefined);
    // 結果画面の「友達と遊ぶ」は入室ダイアログを通らないため、段階の計測に含めません。
    const recordEntry = friendRoom === undefined;
    const entryFailed = (reason: EntryFailureReason) => {
      if (recordEntry) sendFunnelEvent({ name: "entry_failed", intent, game, reason });
    };
    if (recordEntry) sendFunnelEvent({ name: "entry_submitted", intent, game });

    if (intent === "join" && !roomCodeSchema.safeParse(selectedRoomCode).success) {
      setMessage("部屋番号は5桁の数字で入力してください。");
      entryFailed("invalid_room_code");
      return;
    }

    if (!canStoreRoomMembership()) {
      setMessage("このタブでは参加情報を保存できません。ブラウザの設定を確認してください。");
      entryFailed("storage_unavailable");
      return;
    }

    submitting.current = true;
    setIsSubmitting(intent);
    const scope = createRoomEntryScope(
      account,
      () => visit.current === entryVisit && (friendRoom?.isCurrent() ?? true),
    );

    try {
      // 空文字もダイアログの入力値。ルーム名欄を経由しない作成では undefined を渡す。
      const checkDefaultRoomName = editedRoomName === null && roomName !== undefined;
      let user = account.user;
      if (friendRoom) {
        const session = await scope.confirm();
        if (!session) return;
        user = session.user;
        if (user?.profileId !== friendRoom.profileId) return;
      } else if (
        intent === "join" ||
        checkDefaultRoomName ||
        user !== null ||
        !profileInputSchema.shape.name.safeParse(name).success
      ) {
        const session = await scope.confirm();
        if (!session) return;
        user = session.user;
        if (account.user && !user)
          throw new RoomEntryError(
            "ログインの有効期限が切れました。ログインするか、ニックネームを入力して参加してください。",
            "session_expired",
          );
      }
      if (user && !user.profileCompleted) return;
      if (intent === "join") {
        const entryName = user ? undefined : name;
        const result = await joinRoom(selectedRoomCode, entryName, instanceId, {
          scope,
          beforeJoin: async () => {
            try {
              user = await prepareRoomGuest(name, user, avatarPresetId, scope);
            } catch (error) {
              throw new RoomEntryError(
                error instanceof Error ? error.message : "ゲスト情報を保存できませんでした。",
                "guest_failed",
              );
            }
          },
        });
        await scope.waitCurrent();
        scope.assertCurrent();
        if (result.joined) {
          sendFunnelEvent({
            name: "room_joined",
            intent: "join",
            game,
            roomInstanceId: result.room.instanceId,
          });
          roomSounds.playJoin(result.room.instanceId, result.membership.playerId);
        }
        await navigate(getRoomContract.pathFor(selectedRoomCode));
        return;
      }

      if (checkDefaultRoomName && roomName !== defaultRoomName(user, name)) return;

      const friendRoomSettings = friendRoom?.settings;
      const request = contract.request.safeParse(
        createRoomRequests[game]({
          name: user ? undefined : name,
          quickPlay: intent === "quick",
          ...(roomName ? { roomName } : {}),
          ...(intent === "quick" ? { cpuLevel } : {}),
          mode: friendRoomSettings?.mode ?? mode,
          timeControl: friendRoomSettings?.timeControl ?? timeControl,
          threePlayerAttackProhibited:
            friendRoomSettings?.game === "four-shogi"
              ? friendRoomSettings.threePlayerAttackProhibited
              : threePlayerAttackProhibited,
          forbiddenRules:
            friendRoomSettings?.game === "gomoku"
              ? friendRoomSettings.forbiddenRules
              : forbiddenRules,
        }),
      );
      if (!request.success) {
        setMessage("ニックネームを1〜10文字で入力してください。");
        entryFailed("invalid_name");
        return;
      }

      if (!friendRoom) {
        try {
          user = await prepareRoomGuest(name, user, avatarPresetId, scope);
        } catch (error) {
          throw new RoomEntryError(
            error instanceof Error ? error.message : "ゲスト情報を保存できませんでした。",
            "guest_failed",
          );
        }
      }
      if (!user?.profileCompleted) return;
      await scope.waitCurrent();
      scope.assertCurrent();
      const entryName = user.isGuest ? request.data.name : undefined;

      const response = await fetch(`/api${contract.path}?snapshot=1`, {
        method: contract.method,
        headers: {
          "Content-Type": "application/json",
          "X-Legal-Consent": friendRoom?.legalVersion ?? legalVersion,
        },
        body: JSON.stringify({ ...request.data, name: entryName }),
      });
      const body: unknown = await response.json();
      const receivedAt = performance.now();
      // 「友達と遊ぶ」で作成済みの席は、ロビーを離れても同じ本人に保持します。
      const target = friendRoom && response.status === 201 ? "account" : "entry";
      await scope.waitCurrent(target);
      scope.assertCurrent(target);

      if (response.status === 201) {
        const { entry, initial } = splitRoomEntryResponse(body);
        const result = contract.response.parse(entry);
        if (
          result.room.settings.game !== game ||
          result.membership.role !== "host" ||
          !result.room.players.some((player) => player.id === result.membership.playerId)
        ) {
          throw new Error("Membership does not match room");
        }
        const currentVisit = scope.isCurrent();
        if (!currentVisit && readRoomMembershipToken(result.room.id) !== null) return;
        if (!saveRoomMembershipToken(result.room.id, result.membership.token)) {
          throw new Error("Failed to store membership");
        }
        if (!currentVisit) return;
        if (recordEntry)
          sendFunnelEvent({
            name: "room_created",
            intent,
            game,
            roomInstanceId: result.room.instanceId,
            cpus: result.room.players.filter((player) => player.kind === "cpu").length,
          });
        saveGuestName(entryName);
        roomSounds.playJoin(result.room.instanceId, result.membership.playerId);
        saveRoomEntryHandoff(result, initial, receivedAt);
        const state =
          intent === "create" ? createRoomShareIntent(result.room, result.membership) : undefined;
        try {
          await navigate(getRoomContract.pathFor(result.room.id), { state });
        } catch (error) {
          consumeRoomShareIntent(state);
          throw error;
        }
      } else {
        const error = contract.error.parse(body);
        setMessage(entryErrorMessage(error, intent));
        entryFailed(error.error);
      }
    } catch (error) {
      await scope.waitForFocus();
      if (!scope.isCurrent()) return;
      entryFailed(entryFailureReason(error));
      setMessage(
        error instanceof RoomEntryError
          ? error.message
          : error instanceof Response && error.status === 404
            ? "ルームが見つかりません。"
            : intent === "join"
              ? roomEntryErrorMessage(error)
              : "ルームを作成できませんでした。通信を確認して、もう一度お試しください。",
      );
    } finally {
      submitting.current = false;
      setIsSubmitting(null);
    }
  }

  useFriendRoomEntry(
    game,
    !account.loading && !account.error && isSubmitting === null,
    (request) => {
      void submitRoom("create", undefined, undefined, undefined, undefined, request);
    },
  );

  return {
    registrationDraft: restored?.entry,
    name,
    setName,
    roomNameDraft: {
      value: editedRoomName ?? defaultRoomName(account.user, name),
      onChange: setEditedRoomName,
    },
    roomCode,
    setRoomCode,
    mode,
    setMode,
    cpuLevel,
    setCpuLevel,
    timeControl,
    setTimeControl,
    threePlayerAttackProhibited,
    setThreePlayerAttackProhibited,
    forbiddenRules,
    setForbiddenRules,
    isSubmitting,
    message,
    entryFromResult,
    clearMessage: () => {
      setEntryFromResult(false);
      setMessage(null);
    },
    submitRoom,
  };
}
