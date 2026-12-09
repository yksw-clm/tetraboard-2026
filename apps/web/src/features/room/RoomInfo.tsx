import { managedRoomPath, isMatchmakingRoom } from "../matchmaking/managedRoom";
import { gameThemes } from "../../shared/ui/appTheme";
import { gameCatalog } from "@tetraboard/protocol/games";
import { useContext, type ComponentProps, type ReactNode, type RefObject } from "react";
import { roomMatchKind, type Room, type RoomPresence } from "@tetraboard/protocol";
import { AppCard } from "../../shared/ui/AppCard";
import { AppButton, AppButtonLink } from "../../shared/ui/AppButton";
import { Chip } from "@heroui/react";
import { AppIcon } from "../../shared/ui/AppIcon";
import { roomCardHostLabel, roomCardMatchTitle } from "../../shared/roomCardNames";
import { formatClock } from "./roomCommonPresentation";
import type { SharedRoomSession } from "./useRoomTransport";
import { BrowserSettingsButton } from "../../shared/ui/BrowserSettings";
import { boardAppearanceFamily } from "../../shared/boardAppearanceFamily";
import { BoardAppearanceSettingsContext } from "../../shared/boardAppearanceSettingsContext";

function RoomSettingsButton(props: ComponentProps<typeof BrowserSettingsButton>) {
  return (
    <BrowserSettingsButton
      {...props}
      boardAppearance={useContext(BoardAppearanceSettingsContext)}
    />
  );
}

const joinNoticeLabels = {
  default: "参加を通知する",
  granted: "参加を通知中",
  denied: "通知はブラウザで許可されていません",
  unavailable: "このブラウザでは通知を使えません",
};

function liveRoomHeading(room: Room, hostPlayerId: RoomPresence["hostPlayerId"]): string {
  const name = room.roomName ?? roomCardMatchTitle(roomMatchKind(room));
  if (name !== undefined) return name;

  const host = room.players.find(
    (player) => player.id === hostPlayerId && player.kind === "human" && !player.retired,
  );
  return `${roomCardHostLabel(host?.name)}の部屋`;
}

export function RoomInfo({
  session,
  desktop,
  onLeave,
  onShare,
  shareButtonRef,
  onFeedback,
  feedbackButtonRef,
  onRoomSettings,
  roomSettingsButtonRef,
  settingsOpen,
  onSettingsOpenChange,
  settingsDisabled,
}: {
  session: SharedRoomSession;
  desktop: boolean;
  onRoomSettings: () => void;
  roomSettingsButtonRef?: RefObject<HTMLButtonElement | null>;
  settingsOpen?: boolean;
  onSettingsOpenChange?: (open: boolean) => void;
  settingsDisabled?: boolean;
  onLeave: () => void;
  onShare: () => void;
  shareButtonRef?: RefObject<HTMLButtonElement | null>;
  onFeedback: () => void;
  feedbackButtonRef: RefObject<HTMLButtonElement | null>;
}) {
  const { room, presence, membership, joinNotice } = session;
  const managedPath = managedRoomPath(room);
  const showRoomSettings =
    managedPath === null && room.status === "waiting" && membership?.role === "host";
  return (
    <RoomInfoCard
      roomId={room.id}
      heading={desktop ? liveRoomHeading(room, presence.hostPlayerId) : undefined}
      roomName={desktop ? undefined : room.roomName}
      settings={room.settings}
      settingsAction={
        <RoomSettingsButton
          compact
          theme={gameThemes[room.settings.game]}
          appearanceScope={boardAppearanceFamily(room.settings.game) ? "board" : "none"}
          isOpen={settingsOpen}
          onOpenChange={onSettingsOpenChange}
          disabled={settingsDisabled}
        />
      }
    >
      <div className={desktop ? "grid grid-cols-2 gap-2" : "flex flex-col gap-2"}>
        <AppButton
          appearance="secondary"
          size="compact"
          className="w-full"
          onPress={onFeedback}
          ref={feedbackButtonRef}
        >
          不具合・ご意見
        </AppButton>
        <AppButton
          size="compact"
          className="w-full"
          onPress={onShare}
          ref={shareButtonRef}
          appearance="secondary"
        >
          <AppIcon name="copy" />
          ルームを共有
        </AppButton>
        {joinNotice && (
          <AppButton
            appearance="secondary"
            size="compact"
            className={
              showRoomSettings
                ? "w-full whitespace-normal"
                : "col-span-full w-full whitespace-normal"
            }
            isDisabled={joinNotice.permission !== "default"}
            onPress={joinNotice.requestPermission}
          >
            {joinNoticeLabels[joinNotice.permission]}
          </AppButton>
        )}
        {showRoomSettings && (
          <AppButton
            appearance="secondary"
            size="compact"
            className={
              joinNotice ? "w-full bg-surface-muted" : "col-span-full w-full bg-surface-muted"
            }
            ref={roomSettingsButtonRef}
            onPress={onRoomSettings}
            isDisabled={settingsDisabled || !session.canManageSettings}
            aria-haspopup="dialog"
          >
            <AppIcon name="settings" />
            ルーム設定
          </AppButton>
        )}
      </div>
      {membership === null && <p className="text-muted text-xs">観戦中です</p>}
      {membership ? (
        <AppButton
          size="compact"
          className="w-full"
          isDisabled={session.leaving}
          isPending={session.leaving}
          onPress={onLeave}
          appearance="danger"
        >
          <AppIcon name="leave" />
          退室
        </AppButton>
      ) : (
        <AppButtonLink
          size="compact"
          className="w-full"
          to={managedPath !== null ? managedPath : gameCatalog[room.settings.game].lobbyPath}
        >
          {managedPath !== null
            ? isMatchmakingRoom(room)
              ? "マッチングへ"
              : "大会へ戻る"
            : "ロビーへ戻る"}
        </AppButtonLink>
      )}
    </RoomInfoCard>
  );
}

export function RoomInfoCard({
  roomId,
  heading = "ルーム情報",
  roomName,
  settings,
  children,
  settingsAction,
  localCpuLevel,
}: {
  roomId?: string;
  heading?: string;
  roomName?: string;
  settings: Room["settings"];
  children: ReactNode;
  settingsAction?: ReactNode;
  localCpuLevel?: 1 | 2;
}) {
  return (
    <AppCard
      density="compact"
      className="[&_h1]:text-base [&_h1]:font-[750] [@media(max-width:1279px)]:max-w-[720px] [@media(max-width:1279px)]:mx-auto"
    >
      <div className="flex justify-between items-center gap-3">
        <h1 className="min-w-0 whitespace-pre-wrap wrap-anywhere">{heading}</h1>
        <div className="flex shrink-0 items-center gap-2 whitespace-nowrap">
          {roomId !== undefined && (
            <Chip
              className="bg-surface-muted text-ink-secondary text-xs font-bold tracking-[0.04em]"
              size="sm"
            >
              #{roomId}
            </Chip>
          )}
          {settingsAction ?? (
            <RoomSettingsButton
              compact
              theme={gameThemes[settings.game]}
              appearanceScope={boardAppearanceFamily(settings.game) ? "board" : "none"}
            />
          )}
        </div>
      </div>
      {roomName !== undefined && <p className="text-sm font-semibold wrap-anywhere">{roomName}</p>}
      <dl
        className={`grid grid-cols-2 py-1 px-[10px] border border-solid rounded-[18px] [&>div]:flex [&>div]:items-center [&>div]:gap-2 [&>div]:p-1 [&>div]:min-w-0 [&>div>svg]:box-content [&>div>svg]:p-[7px] [&>div>svg]:rounded-control [&>div>svg]:text-brand [&>div>svg]:size-[18px] [&_dt]:text-muted [&_dt]:text-[10px] [&_dt]:font-[650] [&_dd]:text-xs [&_dd]:font-bold [&>div:nth-child(odd)]:border-r [&>div:nth-child(odd)]:border-solid [&>div:nth-child(odd)]:border-line [&>div:nth-child(even)]:pl-[10px] [&>div:nth-child(-n+2)]:border-b [&>div:nth-child(-n+2)]:border-solid [&>div:nth-child(-n+2)]:border-line ${settings.game === "gomoku" || settings.game === "four-gomoku" ? "bg-surface-muted border-line [&>div>svg]:bg-surface-hover" : settings.game === "four-shogi" ? "bg-[#fffaf0] border-[#eee4cd] [&>div>svg]:bg-[#fff0c9]" : "bg-[#f9fbf9] border-[#e8eee8] [&>div>svg]:bg-[#edf5ef]"}`}
      >
        <div>
          <AppIcon name="board" />
          <div>
            <dt>ゲーム名</dt>
            <dd>{gameCatalog[settings.game].name}</dd>
          </div>
        </div>
        {gameCatalog[settings.game].hasModes && (
          <div>
            <AppIcon name="user" />
            <div>
              <dt>対局形式</dt>
              <dd>{settings.mode === "singles" ? "シングルス" : "ダブルス"}</dd>
            </div>
          </div>
        )}
        {localCpuLevel === undefined ? (
          <>
            <div>
              <AppIcon name="clock" />
              <div>
                <dt>持ち時間</dt>
                <dd>
                  {settings.timeControl.mainTimeMs === 0
                    ? "なし"
                    : formatClock(settings.timeControl.mainTimeMs)}
                </dd>
              </div>
            </div>
            <div>
              <AppIcon name="clock" />
              <div>
                <dt>秒読み</dt>
                <dd>
                  {settings.timeControl.byoyomiMs === 0
                    ? "なし"
                    : formatClock(settings.timeControl.byoyomiMs)}
                </dd>
              </div>
            </div>
          </>
        ) : (
          <div>
            <AppIcon name="robot" />
            <div>
              <dt>CPUレベル</dt>
              <dd>CPU Lv{localCpuLevel}</dd>
            </div>
          </div>
        )}
      </dl>
      {settings.game === "gomoku" && (
        <p className="text-xs text-muted">禁手ルール：{settings.forbiddenRules ? "ON" : "OFF"}</p>
      )}
      {settings.game === "four-shogi" && (
        <p className="text-xs text-muted">
          三人攻撃禁止：{settings.threePlayerAttackProhibited ? "ON" : "OFF"}
        </p>
      )}
      {children}
    </AppCard>
  );
}
