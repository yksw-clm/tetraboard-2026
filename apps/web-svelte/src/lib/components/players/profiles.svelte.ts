import { getContext, setContext, onDestroy } from "svelte";
import type { PlayerProfileStore } from "./playerProfileStore.ts";

const key = Symbol("playerProfiles");
export function provideProfiles() {
  let store: PlayerProfileStore | undefined;
  const active = $state<{ id?: string; pinned: boolean }>({ pinned: false });
  const profiles = {
    active,
    async loadStore() {
      const { PlayerProfileStore } = await import("./playerProfileStore.ts");
      return (store ??= new PlayerProfileStore());
    },
  };
  onDestroy(() => store?.clear());
  return setContext(key, profiles);
}
export function useProfiles() {
  return getContext<ReturnType<typeof provideProfiles>>(key);
}
