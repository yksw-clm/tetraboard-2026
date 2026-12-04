import { useEffect, useRef, useState } from "react";
import type { SupporterMembership, SupporterOffer } from "@tetraboard/protocol";
import {
  canManageSupporter,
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
  const { user, loading, error, generation, identityGeneration, isConfirmedSession, refresh } =
    useAccount();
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
    recheckFrom?: string;
  }>();
  const firstViewer = useRef<{ scope: string; viewerRef: string } | null>(null);
  const returning = dismissed?.checkout === checkoutReturned ? null : checkoutReturned;
  const ready =
    Boolean(user) &&
    !loading &&
    !error &&
    isConfirmedSession?.(user) === true &&
    checkoutReturned !== undefined &&
    dismissed?.recheckFrom !== scope;
  const closedForScope = dismissed?.checkout === checkoutReturned && dismissed?.closedFor === scope;

  if (snapshot?.checkout && snapshot.checkout !== returning) setSnapshot(undefined);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const resetAfterRestore = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      controller.abort();
      firstViewer.current = null;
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
    if (!ready || closedForScope || !current()) return dispose;
    const getOffer = () => readSupporterOffer(signal).catch(() => null);
    const getMembership = () => readSupporterMembership(signal).catch(() => null);

    function matchesFirstViewer(value: { viewerRef?: string } | null) {
      if (!current()) return false;
      if (!value?.viewerRef) return true;
      if (firstViewer.current?.scope === scope)
        return firstViewer.current.viewerRef === value.viewerRef;
      firstViewer.current = { scope, viewerRef: value.viewerRef };
      return true;
    }

    function forReturn<T extends { viewerRef?: string }>(value: T | null): T | null {
      if (!current() || !returning || !value) return null;
      if (value.viewerRef === returning.viewerRef && matchesFirstViewer(value)) return value;
      // Cookie が切り替わっている場合は、通常の導線を読み直す前に本人を確認します。
      setSnapshot(undefined);
      setDismissed({ checkout: returning, recheckFrom: scope });
      controller.abort();
      void refresh("supporter-return");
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
      if (returning) {
        const [offer, membership] = await Promise.all([
          getOffer().then(forReturn),
          getMembership().then(forReturn),
        ]);
        if (!current()) return;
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
          const updated = forReturn(await getMembership());
          if (!current()) return;
          if (!updated) continue;
          latestMembership = updated;
          if (updated.active) {
            show(offer, updated, "checked");
            break;
          }
        }
        const latestOffer = forReturn(await getOffer());
        show(latestOffer ?? offer, latestMembership, "checked");
        return;
      }

      const offer = await getOffer();
      if (!matchesFirstViewer(offer)) return;
      const membership = canManageSupporter(offer) ? await getMembership() : null;
      if (!current()) return;
      // 契約管理の導線と資格は、同じセッションの応答がそろってから表示します。
      if (
        (membership && membership.viewerRef !== offer?.viewerRef) ||
        !matchesFirstViewer(membership)
      ) {
        setSnapshot(undefined);
        return;
      }
      show(offer, membership);
    })();
    return dispose;
  }, [
    closedForScope,
    generation,
    isConfirmedSession,
    ready,
    refresh,
    retry,
    returning,
    scope,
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
