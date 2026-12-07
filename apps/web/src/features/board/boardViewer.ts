import { useAccount } from "../account/useAccount";

export function useViewerKey() {
  const { user, identityGeneration } = useAccount();
  return JSON.stringify([
    user?.profileId ?? user?.username,
    user?.isGuest,
    user?.profileCompleted,
    identityGeneration,
  ]);
}

export function canStartBoardWrite(account: ReturnType<typeof useAccount>) {
  return !account.loading && !account.error && (account.isConfirmedSession?.(account.user) ?? true);
}
