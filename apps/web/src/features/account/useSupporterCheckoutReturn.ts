import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { consumeSupporterCheckoutReturn } from "./supporterCheckoutReturn";
import { useAccount } from "./useAccount";

export function useSupporterCheckoutReturn(enabled: boolean): boolean | undefined {
  const { user, loading, error, identityGeneration, isConfirmedSession } = useAccount();
  const location = useLocation();
  const navigate = useNavigate();
  const hasQuery = enabled && new URLSearchParams(location.search).has("supporter");
  const returning = enabled && (hasQuery || location.state?.supporterCheckoutReturn === true);
  const handled = useRef(false);
  const [result, setResult] = useState<{
    profileId: string | null;
    identityGeneration: number | undefined;
  }>();

  useEffect(() => {
    if (!hasQuery) return;
    const params = new URLSearchParams(location.search);
    params.delete("supporter");
    void navigate(
      { pathname: location.pathname, search: params.toString(), hash: location.hash },
      { replace: true, state: { ...location.state, supporterCheckoutReturn: true } },
    );
  }, [hasQuery, location, navigate]);

  useEffect(() => {
    if (
      !returning ||
      hasQuery ||
      loading ||
      error ||
      handled.current ||
      isConfirmedSession?.(user) === false
    )
      return;
    handled.current = true;
    const profileId = consumeSupporterCheckoutReturn();
    // URLの置換後、確認済みの本人についてだけ復帰の記録を消費します。
    // eslint-disable-next-line react/set-state-in-effect
    setResult({
      profileId: user && !user.isGuest && profileId === user.profileId ? profileId : null,
      identityGeneration,
    });
  }, [returning, hasQuery, loading, error, user, identityGeneration, isConfirmedSession]);

  if (!returning) return false;
  if (!result) return undefined;
  return Boolean(
    result.profileId &&
    result.profileId === user?.profileId &&
    !user.isGuest &&
    result.identityGeneration === identityGeneration,
  );
}
