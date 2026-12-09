import {
  publicSupporterBadgeSchema,
  supporterBadgeConsentVersion,
  supporterBadgePlayerPath,
  supporterBadgeVisibilityPath,
  supporterBadgeVisibilitySchema,
  type SupporterBadgeVisibility,
} from "@tetraboard/protocol";
import { useCallback } from "react";
import { useFreshSupporterBadge } from "./useFreshSupporterBadge";

export function useOwnSupporterBadge(scope: string | null, viewerRef?: string | null) {
  const read = useCallback(
    async (signal: AbortSignal) => {
      const setting = await readBadgeVisibility(signal);
      if (!setting || setting.viewerRef !== viewerRef) return { value: null };
      const badgeLifetimeMs =
        setting.badgeUntil && setting.serverTimeMs !== undefined
          ? Date.parse(setting.badgeUntil) - setting.serverTimeMs
          : 0;
      return { value: setting, badgeLifetimeMs };
    },
    [viewerRef],
  );
  const { value, badgeFresh, refresh } = useFreshSupporterBadge(scope, read);
  return { value, months: badgeFresh ? value?.supporterBadgeMonths : null, refresh };
}

export function usePublicSupporterBadge(profileId: string | null, viewerScope: string) {
  const read = useCallback(
    async (signal: AbortSignal) => {
      if (!profileId) return { value: null };
      const path = supporterBadgePlayerPath.replace(":profileId", encodeURIComponent(profileId));
      const response = await fetch(`/api${path}`, {
        credentials: "omit",
        cache: "no-store",
        signal,
      });
      if (!response.ok) throw new Error("Supporter badge unavailable");
      return { value: publicSupporterBadgeSchema.parse(await response.json()).months };
    },
    [profileId],
  );
  return useFreshSupporterBadge(profileId ? `${profileId}:${viewerScope}` : null, read).value;
}

const visibilityUrl = `/api${supporterBadgeVisibilityPath}`;

export async function readBadgeVisibility(signal: AbortSignal) {
  const response = await fetch(visibilityUrl, {
    credentials: "same-origin",
    cache: "no-store",
    signal,
  });
  if (response.status === 401) return null;
  if (!response.ok) throw new Error("Supporter badge settings unavailable");
  return supporterBadgeVisibilitySchema.parse(await response.json());
}

export async function writeBadgeVisibility(input: SupporterBadgeVisibility, signal: AbortSignal) {
  const { intervalId, revision, enabled, viewerRef } = input;
  const response = await fetch(visibilityUrl, {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      intervalId,
      revision,
      enabled,
      viewerRef,
      consentVersion: supporterBadgeConsentVersion,
    }),
  });
  if (!response.ok) throw new Error("Supporter badge settings changed");
}
