import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { lobbyGameRatingsSchema, type LobbyGameRatings } from "@tetraboard/protocol/general-lobby";
import { createFetchStore, watchFetchOnReturn } from "../../shared/fetchStore";
import { useAccount } from "../account/useAccount";
import { checkAccountPrivacy } from "../account/accountPrivacy";
import { lobbyRequest } from "./generalLobbyApi";

const returnInterval = 60_000;

export function useLobbyGameRatings(enabled = true) {
  const account = useAccount();
  const registered = Boolean(account.user && !account.user.isGuest);
  const profileId = account.user?.profileId ?? null;
  const username = account.user?.username ?? null;
  const sharedStore = account.lobbyRatingsStore;
  const key =
    sharedStore?.key ?? JSON.stringify([profileId ?? username, registered, account.readSessionRef]);
  const store = useMemo(
    () => sharedStore ?? createFetchStore<LobbyGameRatings>(key),
    [sharedStore, key],
  );
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const ready = enabled && !account.loading && !account.error;
  const load = useCallback(
    async (signal: AbortSignal) => {
      const data = await lobbyRequest("/lobby/game-ratings", lobbyGameRatingsSchema, signal);
      signal.throwIfAborted();
      if (
        (registered &&
          (!data.viewer ||
            data.viewer.profileId !== profileId ||
            data.viewer.username !== username)) ||
        (!registered && data.viewer)
      ) {
        checkAccountPrivacy();
        throw new Error("Account changed");
      }
      return data;
    },
    [registered, profileId, username],
  );
  useEffect(() => {
    if (!ready) return;
    const read = (minAge: number) => {
      if (document.visibilityState === "visible") void store.load(load, minAge);
    };
    const timer = window.setTimeout(() => read(0), 0);
    const unwatch = watchFetchOnReturn(() => read(returnInterval));
    return () => {
      window.clearTimeout(timer);
      unwatch();
      if (!sharedStore) store.cancel();
    };
  }, [ready, store, sharedStore, load]);
  const data = ready ? snapshot.data : null;
  return {
    games: data?.games ?? null,
    registered,
    loading: account.loading || snapshot.loading,
    error: Boolean(account.error) || (!data && snapshot.error),
    retry: () => {
      if (account.error) return account.refresh("retry");
      if (ready && document.visibilityState === "visible") return store.retry(load);
    },
  };
}

export type LobbyGameRatingsState = ReturnType<typeof useLobbyGameRatings>;
