import { useContext, useEffect, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { AppPageLoading } from "../../shared/ui/AppPageState";
import { readSupporterMembership } from "../supporter/supporterApi";
import { accountRequestGeneration, isCurrentAccountRequest } from "./accountRequestScope";
import {
  clearSupporterSetupReturn,
  hasSupporterSetupReturn,
  readSupporterSetupReturn,
} from "./supporterCheckoutReturn";
import { AccountContext } from "./useAccount";

export function SupporterSetupCompletion({
  enabled,
  generation,
  children,
}: {
  enabled: boolean;
  generation?: number;
  children: ReactNode;
}) {
  const [pending, setPending] = useState(hasSupporterSetupReturn);
  const account = useContext(AccountContext);
  const {
    user,
    revalidating,
    sessionViewerRef,
    isConfirmedSession,
    recheckSupporterSession,
    acceptSupporterSession,
  } = account ?? {};
  const navigate = useNavigate();
  useEffect(() => {
    if (!enabled || !pending || revalidating) return;
    const controller = new AbortController();
    const expected = generation ?? accountRequestGeneration();
    const current = () =>
      isCurrentAccountRequest(expected, controller.signal) &&
      isConfirmedSession?.(user ?? null) === true;
    void Promise.resolve().then(async () => {
      if (!current()) return;
      const record = readSupporterSetupReturn();
      if (record && !sessionViewerRef && recheckSupporterSession?.()) return;
      const membership =
        record && sessionViewerRef
          ? await readSupporterMembership(controller.signal).catch(() => null)
          : null;
      if (!current()) return;
      if (membership && membership.viewerRef !== sessionViewerRef && recheckSupporterSession?.())
        return;
      const stored = readSupporterSetupReturn();
      if (
        record &&
        stored?.viewerRef === record.viewerRef &&
        stored.startedAt === record.startedAt
      ) {
        clearSupporterSetupReturn();
        if (sessionViewerRef === record.viewerRef && membership?.viewerRef === sessionViewerRef) {
          acceptSupporterSession?.();
          void navigate("/supporter", { replace: true });
          return;
        }
      }
      setPending(false);
    });
    return () => controller.abort();
  }, [
    enabled,
    generation,
    navigate,
    pending,
    revalidating,
    user,
    sessionViewerRef,
    isConfirmedSession,
    recheckSupporterSession,
    acceptSupporterSession,
  ]);
  return enabled && pending ? (
    <AppPageLoading message="サポーターの状態を確認しています…" />
  ) : (
    children
  );
}
