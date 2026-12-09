export const loginProviders = ["google", "twitter", "discord"] as const;
export type LoginProvider = (typeof loginProviders)[number];

export type LoginProviderLinkResult =
  | "linked"
  | "already_linked"
  | "in_use"
  | "cancelled"
  | "restart"
  | "unavailable";

export function isLoginProvider(value: unknown): value is LoginProvider {
  return loginProviders.some((provider) => provider === value);
}

export function loginProviderBlocker(profileCompleted: boolean, guestMergePending: boolean) {
  if (guestMergePending) return "guest_merge_pending";
  if (!profileCompleted) return "profile_setup_required";
  return null;
}

export function matchesLoginProvider(
  expected: { provider: LoginProvider; subject: string },
  actual: { provider: LoginProvider; subject: string },
) {
  return expected.provider === actual.provider && expected.subject === actual.subject;
}

export function resolveLoginProviderConflict(
  userId: string,
  credentialOwner: string | null,
  hasProvider: boolean,
): LoginProviderLinkResult {
  if (credentialOwner && credentialOwner !== userId) return "in_use";
  if (credentialOwner === userId || hasProvider) return "already_linked";
  return "unavailable";
}
