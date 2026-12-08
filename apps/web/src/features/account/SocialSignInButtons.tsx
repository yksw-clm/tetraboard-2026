import { useId } from "react";
import { LegalNotice } from "../privacy/LegalNotice";
import { PrivacyLinks } from "../privacy/PrivacyLinks";
import type { SocialProvider } from "./useSocialSignIn";
import { SocialProviderButton } from "./SocialProviderButton";

export function SocialSignInButtons({
  busy,
  pendingProvider = null,
  adminOnly = false,
  consentBelowButtons = false,
  layout = "responsive",
  onSignIn,
}: {
  busy: boolean;
  pendingProvider?: SocialProvider | null;
  adminOnly?: boolean;
  consentBelowButtons?: boolean;
  layout?: "responsive" | "vertical";
  onSignIn: (provider: SocialProvider) => void;
}) {
  const consentId = useId();
  const buttonDescription = consentBelowButtons && !adminOnly ? consentId : undefined;
  return (
    <div className="@container w-full flex flex-col gap-3">
      {!adminOnly && !consentBelowButtons && <LegalNotice />}
      <div
        className={`grid gap-2 ${adminOnly || layout === "vertical" ? "grid-cols-1" : "grid-cols-1 @min-[480px]:grid-cols-2"}`}
      >
        <SocialProviderButton
          provider="google"
          aria-describedby={buttonDescription}
          isDisabled={busy}
          isPending={pendingProvider === "google"}
          onPress={() => onSignIn("google")}
        >
          Googleで続ける
        </SocialProviderButton>
        {!adminOnly && (
          <SocialProviderButton
            provider="discord"
            aria-describedby={buttonDescription}
            isDisabled={busy}
            isPending={pendingProvider === "discord"}
            onPress={() => onSignIn("discord")}
          >
            Discordで続ける
          </SocialProviderButton>
        )}
      </div>
      {!adminOnly && consentBelowButtons && <LegalNotice id={consentId} />}
      {!adminOnly && <PrivacyLinks newTab />}
    </div>
  );
}
