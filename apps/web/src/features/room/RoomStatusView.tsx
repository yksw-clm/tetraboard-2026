import { useId, type ReactNode } from "react";
import { AppButton } from "../../shared/ui/AppButton";
import { AppIcon } from "../../shared/ui/AppIcon";
import { RoomStatusCard } from "./RoomStatusCard";
import { useRoomMobile } from "./useRoomDesktop";

export function RoomStatusView({
  turn,
  message,
  showMessage = false,
  beforeReplay,
  replay,
  replayPanel,
  children,
}: {
  turn?: { name: string; self: boolean; inCheck?: boolean };
  message?: string;
  showMessage?: boolean;
  beforeReplay?: ReactNode;
  replay?: ReactNode;
  replayPanel?: { open: boolean; onToggle: () => void };
  children?: ReactNode;
}) {
  const mobile = useRoomMobile();
  const replayPanelId = useId();
  const panel = mobile && replay ? replayPanel : undefined;
  const replayOpen = panel?.open ?? false;
  const status = (
    <RoomStatusCard
      className={`[@media(min-width:360px)]:[&>button:not(.button--icon-only)]:min-w-16 [@media(min-width:768px)]:[&>button:not(.button--icon-only)]:min-w-[84px] ${replayOpen ? "rounded-t-none" : ""}`}
    >
      <div
        role="status"
        className={
          turn && (!turn.self || turn.inCheck)
            ? "flex min-w-0 flex-1 items-center text-sm font-bold"
            : showMessage && !replay
              ? "min-w-0 truncate text-xs"
              : "sr-only"
        }
      >
        {message ??
          (turn?.self ? (
            "あなたの番です。"
          ) : turn ? (
            <>
              <span className="truncate">{turn.name}</span>
              <span className="shrink-0">の番です。</span>
            </>
          ) : null)}
        {turn?.inCheck && <span className="ml-1 shrink-0 text-danger">王手</span>}
      </div>
      {beforeReplay}
      {panel ? (
        <AppButton
          appearance="secondary"
          size="compact"
          aria-expanded={replayOpen}
          aria-controls={replayPanelId}
          onPress={panel.onToggle}
        >
          棋譜
          <AppIcon name="chevronDown" className={`size-3 ${replayOpen ? "" : "rotate-180"}`} />
        </AppButton>
      ) : (
        replay && <div className="min-w-0 flex-1">{replay}</div>
      )}
      {children}
    </RoomStatusCard>
  );
  if (!panel) return status;

  return (
    <div className="col-start-1 row-start-2 flex min-w-0 flex-col">
      {status}
      <div id={replayPanelId} hidden={!replayOpen} className="order-first mx-[2px] min-w-0">
        {replayOpen && replay}
      </div>
    </div>
  );
}
