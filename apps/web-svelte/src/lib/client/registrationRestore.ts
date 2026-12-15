import { goto } from "$app/navigation";
import { page } from "$app/state";
import type { Draft, RoomEntryIntent } from "./roomEntry.ts";

type RestoredEntry = { intent: RoomEntryIntent; selectedRoomId?: string; draft: Draft };

export function restoreRegistration(apply: (entry: RestoredEntry) => void) {
  const href = page.url.href;
  const path = page.url.pathname + page.url.search;
  const { registrationReturn, ...rest } = page.state as Record<string, unknown>;
  const state = registrationReturn ?? window.history.state?.usr?.registrationReturn;
  if (!state) {
    try {
      if (!sessionStorage.getItem("tetraboard:registration-return")) return;
    } catch {
      return;
    }
  }
  let active = true;
  void import("./registrationReturn.ts").then(async (records) => {
    if (!active || href !== page.url.href) return;
    const stored = records.readRegistrationReturn();
    const value =
      records.parseRegistrationReturn(state) ??
      (stored?.oauthStarted && stored.entry ? stored : null);
    if (!value || value.path !== path) return;
    const create = value.entry && (await import("./roomEntry.ts")).newDraft;
    if (!active || href !== page.url.href) return;
    if (state) void goto(href, { replace: true, shallow: true, state: rest });
    if (stored?.path === path && stored.createdAt === value.createdAt)
      records.clearRegistrationReturn();
    if (value.entry && create) {
      const { intent, selectedRoomId, ...fields } = value.entry;
      apply({ intent, selectedRoomId, draft: { ...create(), ...fields } });
    }
  });
  return () => {
    active = false;
  };
}
