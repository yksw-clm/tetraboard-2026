import { useEffect, useState } from "react";
import type { SupporterOffer } from "@tetraboard/protocol";
import { AppButtonLink } from "../../shared/ui/AppButton";
import { accountRequestGeneration, isCurrentAccountRequest } from "./accountRequestScope";
import { useAccount } from "./useAccount";

export function SupporterManagementLink() {
  const { loading, identityGeneration } = useAccount();
  const [availableFor, setAvailableFor] = useState<number | null>(null);
  useEffect(() => {
    if (loading) return;
    const controller = new AbortController();
    const generation = accountRequestGeneration();
    void fetch("/api/account/supporter/offer", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const data = response.ok ? ((await response.json()) as SupporterOffer) : null;
        if (isCurrentAccountRequest(generation, controller.signal))
          setAvailableFor(
            data?.action === "manage" || data?.managementAvailable
              ? (identityGeneration ?? generation)
              : null,
          );
      })
      .catch(() => {});
    return () => controller.abort();
  }, [loading, identityGeneration]);
  if (
    loading ||
    availableFor === null ||
    (identityGeneration !== undefined && availableFor !== identityGeneration)
  )
    return null;
  return (
    <AppButtonLink to="/account/supporter" className="self-start">
      サポーターの契約管理
    </AppButtonLink>
  );
}
