import { createContext, useContext } from "react";
import type { AccountProfile } from "@tetraboard/protocol";
import type { AccountRecoveryResult } from "./accountRequestScope";
import type { ReadRoomEntrySession, RoomEntryAccountScope } from "./accountApi";

export type SupporterSession = Readonly<{ profileId: string; viewerRef: string }>;
export type BoardFocusRecheck = Readonly<{ session: SupporterSession; deadline: number }>;

export const AccountContext = createContext<{
  user: AccountProfile | null;
  loading: boolean;
  error: string | null;
  pendingSource?: string | null;
  generation?: number;
  sessionViewerRef?: string;
  supporterSession?: SupporterSession;
  // 本人照会中は直前に描画した盤との照合にだけ使います。
  boardFocusRecheck?: BoardFocusRecheck;
  boardHistory?: Readonly<{ hidden: boolean }>;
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
