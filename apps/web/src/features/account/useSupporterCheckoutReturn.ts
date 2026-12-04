import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { consumeSupporterCheckoutReturn } from "./supporterCheckoutReturn";
import { useAccount } from "./useAccount";

export type SupporterCheckoutReturn = { kind: "return" | "cancel"; viewerRef: string };

export function useSupporterCheckoutReturn(
  enabled: boolean,
): SupporterCheckoutReturn | null | undefined {
  const { user, loading, error, identityGeneration, isConfirmedSession, sessionViewerRef } =
    useAccount();
  const location = useLocation();
  const navigate = useNavigate();
  const hasQuery = enabled && new URLSearchParams(location.search).has("supporter");
  const [arrival, setArrival] = useState<{ kind: SupporterCheckoutReturn["kind"] | null }>();
  const handled = useRef(false);
  const [result, setResult] = useState<{
    checkout: SupporterCheckoutReturn | null;
    profileId: string | null;
    identityGeneration: number | undefined;
  }>();

  useEffect(() => {
    if (!enabled) return;
    function resetAfterRestore(event: PageTransitionEvent) {
      if (!event.persisted) return;
      handled.current = true;
      setArrival(undefined);
      setResult(undefined);
    }
    window.addEventListener("pageshow", resetAfterRestore);
    return () => window.removeEventListener("pageshow", resetAfterRestore);
  }, [enabled]);

  useEffect(() => {
    if (!hasQuery) return;
    const params = new URLSearchParams(location.search);
    const kind = params.get("supporter");
    const navigation = performance.getEntriesByType?.("navigation")[0] as
      | PerformanceNavigationTiming
      | undefined;
    // 実際のクエリと読み込み種別を、履歴を置換する前に確認します。
    // eslint-disable-next-line react/set-state-in-effect
    setArrival({
      kind:
        navigation?.type === "navigate" && (kind === "return" || kind === "cancel") ? kind : null,
    });
    params.delete("supporter");
    void navigate(
      { pathname: location.pathname, search: params.toString(), hash: location.hash },
      { replace: true, state: { ...location.state, supporterCheckoutReturn: true } },
    );
  }, [hasQuery, location, navigate]);

  useEffect(() => {
    if (
      !arrival ||
      hasQuery ||
      loading ||
      handled.current ||
      (!error && isConfirmedSession?.(user) === false)
    )
      return;
    handled.current = true;
    const record = consumeSupporterCheckoutReturn();
    const matches = Boolean(
      !error &&
      user &&
      !user.isGuest &&
      record &&
      record.profileId === user.profileId &&
      record.viewerRef === sessionViewerRef,
    );
    // 照合できない場合も記録を消費し、通常のマイページへ戻します。
    // eslint-disable-next-line react/set-state-in-effect
    setResult({
      checkout:
        matches && record && arrival.kind
          ? { kind: arrival.kind, viewerRef: record.viewerRef }
          : null,
      profileId: matches ? (record?.profileId ?? null) : null,
      identityGeneration,
    });
  }, [
    arrival,
    hasQuery,
    loading,
    error,
    user,
    identityGeneration,
    isConfirmedSession,
    sessionViewerRef,
  ]);

  if (!enabled || (!hasQuery && !arrival)) return null;
  if (!result) return undefined;
  return result.profileId === user?.profileId &&
    !user?.isGuest &&
    result.identityGeneration === identityGeneration &&
    result.checkout?.viewerRef === sessionViewerRef
    ? result.checkout
    : null;
}
