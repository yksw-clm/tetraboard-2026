import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { Navigate } from "react-router";
import { AppPageLoading } from "../../shared/ui/AppPageState";
import { readGuestRegistration } from "./guestRegistration";
import { SupporterSetupCompletion } from "./SupporterSetupCompletion";
import { clearSupporterSetupReturn } from "./supporterCheckoutReturn";
import {
  clearRegistrationReturn,
  readRegistrationReturn,
  parseRegistrationReturn,
} from "./registrationReturn";

const GuestRegistrationCompletion = lazy(async () => ({
  default: (await import("./GuestRegistrationCompletion")).GuestRegistrationCompletion,
}));

export function RegistrationCompletion({
  children,
  enabled,
  guestMergePending = false,
  generation,
}: {
  children: ReactNode;
  enabled: boolean;
  guestMergePending?: boolean;
  generation?: number;
}) {
  const [destination] = useState(readRegistrationReturn);
  const [handoff] = useState(readGuestRegistration);
  const validDestination = parseRegistrationReturn(destination);
  const returnFromOAuth = enabled && validDestination?.oauthStarted;
  useEffect(() => {
    if (enabled && !handoff) clearRegistrationReturn();
    if (returnFromOAuth && !handoff) clearSupporterSetupReturn();
  }, [enabled, handoff, returnFromOAuth]);
  if (handoff?.linkGuest && guestMergePending) return children;
  if (handoff)
    return (
      <Suspense fallback={<AppPageLoading message="登録の状態を確認しています…" />}>
        <GuestRegistrationCompletion flow={handoff}>{children}</GuestRegistrationCompletion>
      </Suspense>
    );
  return returnFromOAuth ? (
    <Navigate to={validDestination.path} state={{ registrationReturn: validDestination }} replace />
  ) : (
    <SupporterSetupCompletion enabled={enabled} generation={generation}>
      {children}
    </SupporterSetupCompletion>
  );
}
