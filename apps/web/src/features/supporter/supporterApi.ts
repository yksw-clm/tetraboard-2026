import type { SupporterOffer } from "@tetraboard/protocol";

export const supporterContact = "mailto:support@tetraboard.net";

export type SupporterMembership = {
  active: boolean;
  until: string | null;
  cancelAtPeriodEnd: boolean;
};

export function canManageSupporter(offer: SupporterOffer | null) {
  return offer?.action === "manage" || offer?.managementAvailable === true;
}

export async function readSupporterOffer(signal: AbortSignal): Promise<SupporterOffer> {
  const response = await fetch("/api/account/supporter/offer", { cache: "no-store", signal });
  if (!response.ok) throw new Error("Supporter offer unavailable");
  return (await response.json()) as SupporterOffer;
}

export async function readSupporterMembership(signal: AbortSignal): Promise<SupporterMembership> {
  const response = await fetch("/api/account/supporter", { cache: "no-store", signal });
  if (!response.ok) throw new Error("Supporter membership unavailable");
  return (await response.json()) as SupporterMembership;
}

export function waitForSupporter(delay: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(finish, delay);
    signal.addEventListener("abort", finish, { once: true });
    function finish() {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    }
  });
}
