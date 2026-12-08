import { LegalNotice } from "../privacy/LegalNotice";
import { RoomEntryMessage } from "./RoomEntryMessage";
import { PrivacyLinks } from "../privacy/PrivacyLinks";
import { GomokuForbiddenControl } from "./GomokuForbiddenControl";
import { gameCatalog } from "@tetraboard/protocol/games";
import { defaultGameId, type GameId } from "@tetraboard/protocol/games";
import { TimeControlSetting } from "../room/TimeControlSetting";
import { RoomIdentityFields } from "../account/RoomIdentityFields";
import { getRoomEntryProfile } from "../account/roomEntryProfile";
import { useAccount } from "../account/useAccount";
import { AppButton } from "../../shared/ui/AppButton";
import { roomNameInputSchema } from "@tetraboard/protocol";
import { RoomNameField } from "../room/RoomNameField";
import { AppTextField } from "../../shared/ui/AppTextField";
import { type RoomTimeControl, type RoomMode } from "@tetraboard/protocol";
import { AppDialog } from "../../shared/ui/AppDialog";
import { AppIcon } from "../../shared/ui/AppIcon";
import { type RoomEntryIntent } from "./useRoomEntry";
import { type AppTheme } from "../../shared/ui/appTheme";
import { useEffect, useRef, useState } from "react";
import { sendFunnelEvent } from "../../shared/funnelEvents";
import { type AvatarPresetId } from "@tetraboard/protocol";
import { randomGuestAvatar } from "../account/guestAvatar";
import { RoomModeSetting } from "./RoomModeSetting";
import { ThreePlayerAttackSetting } from "./ThreePlayerAttackSetting";

export type RoomNameDraft = { value: string; onChange: (value: string) => void };

export function RoomEntryDialog({
  game = defaultGameId,
  intent,
  selectedRoomId,
  name,
  roomNameDraft,
  roomCode,
  mode,
  timeControl,
  onTimeControlChange,
  forbiddenRules,
  onForbiddenRulesChange,
  threePlayerAttackProhibited,
  busy,
  message,
  theme = "default",
  unavailable = false,
  onNameChange,
  onRoomCodeChange,
  onModeChange,
  onThreePlayerAttackChange,
  onSubmit,
  onClose,
}: {
  game?: GameId;
  intent: RoomEntryIntent;
  selectedRoomId?: string;
  name: string;
  roomNameDraft?: RoomNameDraft;
  roomCode: string;
  mode: RoomMode;
  timeControl: RoomTimeControl;
  onTimeControlChange: (value: RoomTimeControl) => void;
  threePlayerAttackProhibited?: boolean;
  forbiddenRules?: boolean;
  onForbiddenRulesChange?: (enabled: boolean) => void;
  busy: boolean;
  message: string | null;
  theme?: AppTheme;
  unavailable?: boolean;
  onNameChange: (value: string) => void;
  onRoomCodeChange: (value: string) => void;
  onModeChange: (mode: RoomMode) => void;
  onThreePlayerAttackChange?: (prohibited: boolean) => void;
  onSubmit: (avatarPresetId?: AvatarPresetId, roomName?: string) => void;
  onClose: () => void;
}) {
  const account = useAccount();
  const [avatarPresetId, setAvatarPresetId] = useState(randomGuestAvatar);
  const opened = useRef(false);
  useEffect(() => {
    // 開発時の StrictMode の再実行でも、1回の表示で1回だけ送ります。
    if (opened.current) return;
    opened.current = true;
    sendFunnelEvent({ name: "entry_opened", intent, game });
  }, [game, intent]);
  const parsedRoomName = roomNameInputSchema.safeParse(
    intent === "join" ? "" : (roomNameDraft?.value ?? ""),
  );
  const blocked = unavailable || busy || account.loading || Boolean(account.error);
  const title =
    intent === "create"
      ? "ルームを作る"
      : selectedRoomId
        ? `ルーム ${selectedRoomId} に参加`
        : "ルーム番号で参加";

  const compactIntro = intent !== "join";
  const visibilityNotice = <p className="text-sm text-muted">対局の棋譜・結果は公開されます。</p>;
  const description = (
    <p className="text-muted text-[13px] leading-[1.8]">
      {unavailable
        ? "四人将棋のオンライン対局は準備中です。入力項目は確認できますが、まだルームの作成・参加はできません。"
        : intent === "create"
          ? "ルームを作って、招待URLを友達に共有しましょう。公開ルーム一覧からも参加できます。"
          : account.user
            ? "アカウントのプロフィールで参加します。"
            : "対局で使うニックネームを入力してください。"}
    </p>
  );

  return (
    <AppDialog
      title={title}
      busy={busy}
      onClose={onClose}
      theme={theme}
      compactHeader={compactIntro}
    >
      {compactIntro ? (
        <div className="flex flex-col gap-1">
          {description}
          {visibilityNotice}
        </div>
      ) : (
        description
      )}
      <form
        className={`flex flex-col gap-[22px] ${compactIntro ? "mt-[22px]" : "mt-6"}`}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!blocked && parsedRoomName.success)
            onSubmit(
              getRoomEntryProfile(account.user) ? undefined : avatarPresetId,
              intent !== "join" && roomNameDraft ? (parsedRoomName.data ?? "") : undefined,
            );
        }}
      >
        {!compactIntro && visibilityNotice}
        <RoomIdentityFields
          name={name}
          onChange={onNameChange}
          busy={busy}
          id="nickname"
          avatarPresetId={avatarPresetId}
          onAvatarChange={setAvatarPresetId}
        />

        {intent === "join" ? (
          selectedRoomId ? (
            <p className="py-[13px] px-4 rounded-control text-muted bg-entry-room-surface text-[13px] [&_strong]:ml-3 [&_strong]:text-ink [&_strong]:text-[17px] [&_strong]:tabular-nums [&_strong]:tracking-[0.08em]">
              参加するルーム <strong>{selectedRoomId}</strong>
            </p>
          ) : (
            <AppTextField value={roomCode} onChange={onRoomCodeChange} isDisabled={busy}>
              <AppTextField.Label>ルーム番号</AppTextField.Label>
              <AppTextField.Input
                id="room-code"
                className="tabular-nums tracking-[0.2em]"
                inputMode="numeric"
                autoComplete="off"
                placeholder="12345"
              />
              <AppTextField.Description>友達から教えてもらった5桁の番号</AppTextField.Description>
            </AppTextField>
          )
        ) : (
          <>
            {roomNameDraft && (
              <RoomNameField
                {...roomNameDraft}
                disabled={busy}
                error={parsedRoomName.error?.issues[0]?.message}
              />
            )}
            {gameCatalog[game].hasModes && (
              <RoomModeSetting mode={mode} onChange={onModeChange} disabled={busy} />
            )}
            {forbiddenRules !== undefined && onForbiddenRulesChange && (
              <GomokuForbiddenControl
                enabled={forbiddenRules}
                disabled={busy}
                onChange={onForbiddenRulesChange}
              />
            )}
            {threePlayerAttackProhibited !== undefined && onThreePlayerAttackChange && (
              <ThreePlayerAttackSetting
                prohibited={threePlayerAttackProhibited}
                disabled={busy}
                onChange={onThreePlayerAttackChange}
              />
            )}
            <TimeControlSetting
              timeControl={timeControl}
              onChange={onTimeControlChange}
              disabled={busy}
              theme={theme}
            />
          </>
        )}
        {message && <RoomEntryMessage message={message} />}
        <LegalNotice />
        <AppButton
          type="submit"
          className="w-full min-h-12"
          isDisabled={blocked || !parsedRoomName.success}
          isPending={busy}
        >
          {unavailable ? "準備中" : intent === "join" ? "参加する" : "ルームを作る"}
          {!unavailable && <AppIcon name="arrow" />}
        </AppButton>
        <PrivacyLinks newTab />
      </form>
    </AppDialog>
  );
}
