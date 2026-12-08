import { useEffect, useState } from "react";
import type { SupporterMembership, SupporterOffer } from "@tetraboard/protocol";
import {
  canManageSupporter,
  matchesSupporterSession,
  readSupporterMembership,
  readSupporterOffer,
  waitForSupporter,
} from "../supporter/supporterApi";
import { accountRequestGeneration, isCurrentAccountRequest } from "./accountRequestScope";
import { useAccount } from "./useAccount";
import type { SupporterCheckoutReturn } from "./useSupporterCheckoutReturn";

const pollDelays = [5_000, 10_000, 20_000, 30_000];
type CheckoutStatus = "waiting" | "resume" | "confirm" | "checked";

export function useProfileSupporter(checkoutReturned: SupporterCheckoutReturn | null | undefined) {
  const {
    user,
    loading,
    revalidating,
    error,
    generation,
    identityGeneration,
    isConfirmedSession,
    sessionViewerRef,
    recheckSupporterSession,
    acceptSupporterSession,
  } = useAccount();
  const scope = `${user?.profileId ?? "anonymous"}:${identityGeneration}:${generation}`;
  const [snapshot, setSnapshot] = useState<{
    scope: string;
    offer: SupporterOffer | null;
    membership: SupporterMembership | null;
    checkoutStatus: CheckoutStatus | null;
    checkout: SupporterCheckoutReturn | null;
  }>();
  const [retry, setRetry] = useState(0);
  const [dismissed, setDismissed] = useState<{
    checkout: SupporterCheckoutReturn;
    closedFor?: string;
  }>();
  const [blockedFor, setBlockedFor] = useState<string>();
  const returning = dismissed?.checkout === checkoutReturned ? null : checkoutReturned;
  const checkingReturn = Boolean(returning && revalidating);
  const ready =
    Boolean(user) &&
    !loading &&
    !error &&
    isConfirmedSession?.(user) === true &&
    checkoutReturned !== undefined &&
    blockedFor !== scope;
  const closedForScope = dismissed?.checkout === checkoutReturned && dismissed?.closedFor === scope;

  if (snapshot?.checkout && snapshot.checkout !== returning) setSnapshot(undefined);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const resetAfterRestore = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      controller.abort();
      setSnapshot(undefined);
    };
    window.addEventListener("pageshow", resetAfterRestore);
    const dispose = () => {
      controller.abort();
      window.removeEventListener("pageshow", resetAfterRestore);
    };
    const requestGeneration = generation ?? accountRequestGeneration();
    const current = () =>
      isCurrentAccountRequest(requestGeneration, signal) && isConfirmedSession?.(user) === true;
    if (!ready || checkingReturn || closedForScope || !current()) return dispose;
    const getOffer = () => readSupporterOffer(signal).catch(() => null);
    const getMembership = () => readSupporterMembership(signal).catch(() => null);

    function hold() {
      setSnapshot(undefined);
      setBlockedFor(scope);
      if (returning) setDismissed({ checkout: returning });
      controller.abort();
      recheckSupporterSession?.();
    }

    function verified<T extends { viewerRef?: string }>(value: T | null): T | null {
      if (!current() || !value) return null;
      if (
        matchesSupporterSession(user, sessionViewerRef, value.viewerRef) &&
        (!returning || value.viewerRef === returning.viewerRef)
      )
        return value;
      hold();
      return null;
    }

    function show(
      offer: SupporterOffer | null,
      membership: SupporterMembership | null,
      checkoutStatus: CheckoutStatus | null = null,
    ) {
      if (!current()) return;
      if (returning && membership?.active === false && offer?.action === "closed") {
        setDismissed({ checkout: returning, closedFor: scope });
        setSnapshot({ scope, offer, membership: null, checkoutStatus: null, checkout: null });
      } else {
        setSnapshot({ scope, offer, membership, checkoutStatus, checkout: returning ?? null });
      }
    }

    void (async () => {
      if (user && !user.isGuest && !sessionViewerRef) {
        await Promise.resolve();
        if (current()) hold();
        return;
      }
      if (returning) {
        const [offer, membership] = await Promise.all([
          getOffer().then(verified),
          getMembership().then(verified),
        ]);
        if (!current()) return;
        if (offer && membership) acceptSupporterSession?.();
        if (membership?.active || (membership && offer?.action === "closed")) {
          show(offer, membership, "checked");
          return;
        }
        if (
          returning.kind === "cancel" &&
          membership &&
          offer &&
          (offer.action === "resume" || offer.action === "confirm")
        ) {
          show(offer, membership, offer.action);
          return;
        }
        if (offer || membership) show(offer, membership, "waiting");
        let latestMembership = membership;
        for (const delay of pollDelays) {
          await waitForSupporter(delay, signal);
          if (!current()) return;
          const updated = verified(await getMembership());
          if (!current()) return;
          if (!updated) continue;
          latestMembership = updated;
          if (updated.active) {
            show(offer, updated, "checked");
            break;
          }
        }
        const latestOffer = verified(await getOffer());
        show(latestOffer ?? offer, latestMembership, "checked");
        return;
      }

      const offer = verified(await getOffer());
      if (!current()) return;
      const manage = canManageSupporter(offer);
      const membership = manage ? verified(await getMembership()) : null;
      if (!current()) return;
      if (offer && (!manage || membership)) acceptSupporterSession?.();
      show(offer, membership);
    })();
    return dispose;
  }, [
    checkingReturn,
    closedForScope,
    generation,
    isConfirmedSession,
    ready,
    recheckSupporterSession,
    acceptSupporterSession,
    retry,
    returning,
    scope,
    sessionViewerRef,
    user,
  ]);

  const view =
    ready && snapshot?.scope === scope && snapshot.checkout === (returning ?? null)
      ? snapshot
      : undefined;
  return {
    offer: view?.offer ?? null,
    membership: view?.membership ?? null,
    checkoutStatus: returning ? (view?.checkoutStatus ?? null) : null,
    checkStatus() {
      if (!returning || !view || view.checkoutStatus === "waiting") return;
      setSnapshot(undefined);
      setRetry((previous) => previous + 1);
    },
  };
}
