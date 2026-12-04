import { useEffect, useState } from "react";
import type { SupporterOffer } from "@tetraboard/protocol";
import {
  canManageSupporter,
  readSupporterMembership,
  readSupporterOffer,
  waitForSupporter,
  type SupporterMembership,
} from "../supporter/supporterApi";
import { readAccount } from "./accountApi";
import { accountRequestGeneration, isCurrentAccountRequest } from "./accountRequestScope";
import { useAccount } from "./useAccount";

const pollDelays = [0, 5_000, 10_000, 20_000, 30_000];

export function useProfileSupporter(checkoutReturned: boolean | undefined) {
  const { user, loading, error, generation, identityGeneration } = useAccount();
  const profileId = user?.profileId;
  const identity = `${profileId ?? "anonymous"}:${identityGeneration}`;
  const scope = `${identity}:${generation}`;
  const [snapshot, setSnapshot] = useState<{
    scope: string;
    offer: SupporterOffer | null;
    membership: SupporterMembership | null;
    waiting: boolean;
  }>();
  const [retry, setRetry] = useState<{ scope: string }>();
  const [unconfirmedFor, setUnconfirmedFor] = useState<string>();
  const unconfirmed = unconfirmedFor === identity;
  const ready =
    Boolean(user) && !loading && !error && !unconfirmed && checkoutReturned !== undefined;

  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    const { signal } = controller;
    const requestGeneration = accountRequestGeneration();
    const current = () => isCurrentAccountRequest(requestGeneration, signal);
    const getOffer = () => readSupporterOffer(signal).catch(() => null);
    const getMembership = () => readSupporterMembership(signal).catch(() => null);
    async function matchesSession() {
      if (!current()) return false;
      // 別タブで Cookie が変わっていても、このタブの認証世代は変わらない場合があります。
      const sessionUser = await readAccount(signal).catch(() => null);
      if (!current()) return false;
      if (profileId && sessionUser?.profileId === profileId && !sessionUser.isGuest) return true;
      setUnconfirmedFor(identity);
      controller.abort();
      return false;
    }
    const show = (
      offer: SupporterOffer | null,
      membership: SupporterMembership | null,
      waiting = false,
    ) => {
      if (current()) setSnapshot({ scope, offer, membership, waiting });
    };

    void (async () => {
      if (checkoutReturned) {
        const manual = retry?.scope === scope;
        const offerRead = manual ? getOffer() : null;
        let membership = null;
        for (const delay of manual ? [0] : pollDelays) {
          if (delay) await waitForSupporter(delay, signal);
          if (!current()) return;
          membership = await getMembership();
          if (!(await matchesSession())) return;
          if (membership?.active) break;
        }
        if (membership?.active) show(null, membership, true);
        const offer = await (offerRead ?? getOffer());
        if (await matchesSession()) show(offer, membership);
        return;
      }

      const offer = await getOffer();
      if (!current()) return;
      show(offer, null);
      if (canManageSupporter(offer)) show(offer, await getMembership());
    })();
    return () => controller.abort();
  }, [checkoutReturned, identity, profileId, ready, retry, scope]);

  const view = snapshot?.scope === scope ? snapshot : undefined;
  const offer = ready ? (view?.offer ?? null) : null;
  return {
    showCheckoutStatus: checkoutReturned && !unconfirmed,
    offer,
    membership: view?.membership ?? null,
    waiting: !view || view.waiting,
    checkStatus() {
      if (!view || view.waiting) return;
      setSnapshot({ ...view, waiting: true });
      setRetry({ scope });
    },
  };
}
