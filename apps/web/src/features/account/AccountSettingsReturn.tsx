import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router";
import { loginProviderReturn } from "./loginProviders";

export function AccountSettingsReturn({ children }: { children: ReactNode }) {
  const { search } = useLocation();
  const returning = loginProviderReturn(search);
  return returning ? (
    <Navigate
      to="/account/settings"
      state={{ loginProviderResult: returning.result, loginProviderAttemptId: returning.attemptId }}
      replace
    />
  ) : (
    children
  );
}
