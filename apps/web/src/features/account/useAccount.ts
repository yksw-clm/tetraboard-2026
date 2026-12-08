import { createContext, useContext } from "react";
import type { AccountProfile } from "@tetraboard/protocol";
import type { LobbyGameRatings } from "@tetraboard/protocol/general-lobby";
import type { createFetchStore } from "../../shared/fetchStore";
import type { AccountRecoveryResult } from "./accountRequestScope";
import type { ReadRoomEntrySession, RoomEntryAccountScope } from "./accountApi";

export type SupporterSession = Readonly<{ profileId: string; viewerRef: string }>;
export type SessionFocusRecheck = Readonly<{ session: SupporterSession; deadline: number }>;
export type BoardFocusRecheck = SessionFocusRecheck;
export type BoardHistory = Readonly<{ hidden: boolean }>;

export const AccountContext = createContext<{
  user: AccountProfile | null;
  loading: boolean;
  revalidating?: boolean;
  focusCheckFailed?: boolean;
  waitForSession?: (generation: number | undefined) => Promise<boolean> | undefined;
  error: string | null;
  pendingSource?: string | null;
  generation?: number;
  readonly profileReconnectPending?: boolean;
  sessionViewerRef?: string;
  readSessionRef?: string;
  lobbyRatingsStore?: ReturnType<typeof createFetchStore<LobbyGameRatings>>;
  supporterSession?: SupporterSession;
  sessionFocusRecheck?: SessionFocusRecheck;
  // 本人と資格を照会し直す間、直前に描画した盤との照合に使います。
  boardFocusRecheck?: BoardFocusRecheck;
  boardHistory?: BoardHistory;
  isCurrentSupporterSession?: (session: SupporterSession) => boolean;
  roomEntrySessionChanged?: boolean;
  roomEntryScope?: () => RoomEntryAccountScope;
  confirmRoomEntry?: (
    isCurrent?: () => boolean,
    readSession?: ReadRoomEntrySession,
  ) => Promise<({ user: AccountProfile | null } & RoomEntryAccountScope) | null>;
  recheckSupporterSession?: () => boolean;
  acceptSupporterSession?: () => void;
  identityGeneration?: number;
  isConfirmedSession?: (user: AccountProfile | null) => boolean;
  beginSignOut?: () => () => void;
  sessionLost?: boolean;
  recoverUnauthorized?: (generation: number) => Promise<AccountRecoveryResult>;
  refresh: (source?: string) => Promise<void>;
  update: (user: AccountProfile | null, source?: "profile-save") => void;
} | null>(null);
export function useAccount() {
  const account = useContext(AccountContext);
  if (!account) throw new Error("AccountLayout is required");
  return account;
}
