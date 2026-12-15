import type { SupporterMembership, SupporterOffer } from "@tetraboard/protocol";
import type { SessionUser } from "../../client/session.ts";
import { loadSession } from "../../client/session.svelte.ts";
import { readSupporterSetupReturn, consumeSupporterSetupReturn } from "../../client/guestMerge.ts";

export type Checkout = "return" | "cancel";
export function consumeCheckout(kind: string, user: SessionUser | null) {
  const key = "tetraboard:supporter-checkout";
  try {
    const saved = sessionStorage.getItem(key);
    sessionStorage.removeItem(key);
    if (
      !saved ||
      !user ||
      user.isGuest ||
      !user.profileId ||
      !user.viewerRef ||
      !/^[A-Za-z0-9_-]{22}$/.test(user.viewerRef)
    )
      return null;
    const record = JSON.parse(saved);
    if (
      Object.keys(record).length !== 3 ||
      record.profileId !== user.profileId ||
      record.viewerRef !== user.viewerRef ||
      typeof record.startedAt !== "number"
    )
      return null;
    const age = Date.now() - record.startedAt;
    const navigation = performance.getEntriesByType?.("navigation")[0] as
      | PerformanceNavigationTiming
      | undefined;
    if (
      age < 0 ||
      age >= 70 * 60000 ||
      navigation?.type !== "navigate" ||
      (kind !== "return" && kind !== "cancel")
    )
      return null;
    return { owner: user.profileId, viewer: user.viewerRef, kind: kind as Checkout };
  } catch {
    return null;
  }
}
async function read<T>(signal: AbortSignal, path = ""): Promise<T | null> {
  try {
    const response = await fetch("/api/account/supporter" + path, { cache: "no-store", signal });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}
export function finishSetup(viewer: string | undefined, signal: AbortSignal) {
  const record = readSupporterSetupReturn();
  if (!record) {
    consumeSupporterSetupReturn();
    return;
  }
  const membership = viewer ? read<SupporterMembership>(signal) : Promise.resolve(null);
  return membership.then((value) => {
    if (signal.aborted) return;
    const latest = readSupporterSetupReturn();
    if (!latest || latest.viewerRef !== record.viewerRef || latest.startedAt !== record.startedAt)
      return;
    consumeSupporterSetupReturn();
    if (viewer === record.viewerRef && value?.viewerRef === viewer)
      window.location.replace("/supporter");
  });
}
export type SupporterView = {
  offer: SupporterOffer | null;
  membership: SupporterMembership | null;
  status?: "waiting" | "resume" | "confirm" | "checked";
};
export function canManage(offer: SupporterOffer | null) {
  return offer?.action === "manage" || offer?.managementAvailable === true;
}
export function watchSupporter(
  viewer: string | undefined,
  checkout: Checkout | undefined,
  show: (value: SupporterView) => void,
) {
  const controller = new AbortController();
  const { signal } = controller;
  let timer: ReturnType<typeof setTimeout>;
  function verify<T extends { viewerRef?: string }>(value: T | null) {
    if (value && value.viewerRef !== viewer && !signal.aborted) {
      controller.abort();
      show({ offer: null, membership: null });
      void loadSession(fetch, true);
    }
    return value;
  }
  const getOffer = () => read<SupporterOffer>(signal, "/offer").then(verify);
  const getMembership = () => read<SupporterMembership>(signal).then(verify);
  function publish(
    offer: SupporterOffer | null,
    membership: SupporterMembership | null,
    status?: SupporterView["status"],
  ) {
    if (signal.aborted) return;
    if (offer?.action === "closed" && membership?.active === false)
      show({ offer, membership: null });
    else show({ offer, membership, status });
  }
  async function check() {
    if (!checkout) {
      const offer = await getOffer();
      publish(offer, canManage(offer) ? await getMembership() : null);
      return;
    }
    const [offer, initial] = await Promise.all([getOffer(), getMembership()]);
    if (initial && (initial.active || offer?.action === "closed"))
      return publish(offer, initial, "checked");
    if (
      checkout === "cancel" &&
      initial &&
      (offer?.action === "resume" || offer?.action === "confirm")
    )
      return publish(offer, initial, offer.action);
    if (offer || initial) publish(offer, initial, "waiting");
    let membership = initial;
    const delays = [5000, 10000, 20000, 30000];
    function poll() {
      if (signal.aborted) return;
      const delay = delays.shift();
      if (!delay || membership?.active) {
        void getOffer().then((next) => publish(next ?? offer, membership, "checked"));
        return;
      }
      timer = setTimeout(async () => {
        membership = (await getMembership()) ?? membership;
        if (membership?.active) publish(offer, membership, "checked");
        poll();
      }, delay);
    }
    poll();
  }
  void check();
  return () => {
    clearTimeout(timer);
    controller.abort();
  };
}
