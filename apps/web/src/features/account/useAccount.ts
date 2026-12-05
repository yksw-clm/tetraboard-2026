import { createContext, useContext } from "react";
import type { AccountProfile } from "@tetraboard/protocol";
import type { AccountRecoveryResult } from "./accountRequestScope";
export const AccountContext = createContext<{
  user: AccountProfile | null;
  loading: boolean;
  error: string | null;
  pendingSource?: string | null;
  generation?: number;
  sessionViewerRef?: string;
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
