import type {
  AccountProfile,
  SupporterAvatarFrame,
  SupporterAvatarFrameInput,
  SupporterMembership,
  SupporterOffer,
} from "@tetraboard/protocol";

export const supporterContact = "mailto:support@tetraboard.net";

export function matchesSupporterSession(
  user: AccountProfile | null,
  sessionViewerRef: string | undefined,
  viewerRef: string | undefined,
) {
  return user && !user.isGuest
    ? Boolean(sessionViewerRef && viewerRef === sessionViewerRef)
    : sessionViewerRef === undefined && viewerRef === undefined;
}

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

export async function readSupporterAvatarFrame(
  signal: AbortSignal,
): Promise<SupporterAvatarFrame | null> {
  const response = await fetch("/api/account/supporter/avatar-frame", {
    cache: "no-store",
    signal,
  });
  if (response.status === 401) return null;
  if (!response.ok) throw new Error("Supporter avatar frame unavailable");
  return (await response.json()) as SupporterAvatarFrame;
}

export async function saveSupporterAvatarFrame(
  input: SupporterAvatarFrameInput,
  signal: AbortSignal,
): Promise<SupporterAvatarFrame | "session_changed"> {
  const response = await fetch("/api/account/supporter/avatar-frame", {
    method: "POST",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
    signal,
  });
  if (response.status === 409) return "session_changed";
  if (!response.ok) throw new Error("Supporter avatar frame save failed");
  return (await response.json()) as SupporterAvatarFrame;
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
