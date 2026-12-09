import { useId } from "react";
import { LegalNotice } from "../privacy/LegalNotice";
import { PrivacyLinks } from "../privacy/PrivacyLinks";
import {
  loginProviderNames,
  providersWithX,
  standardProviders,
  xLoginEnabled,
  type SocialProvider,
} from "./socialProviders";
import { SocialProviderButton } from "./SocialProviderButton";

const googleOnly = ["google"] as const;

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
  "use no memo";

  const consentId = useId();
  const buttonDescription = consentBelowButtons && !adminOnly ? consentId : undefined;
  const providers = adminOnly ? googleOnly : xLoginEnabled() ? providersWithX : standardProviders;
  return (
    <div className="@container w-full flex flex-col gap-3">
      {!adminOnly && !consentBelowButtons && <LegalNotice />}
      <div
        className={`grid grid-cols-1 gap-2 ${providers.length === 2 && layout === "responsive" ? "@min-[480px]:grid-cols-2" : ""}`}
      >
        {providers.map((provider) => (
          <SocialProviderButton
            key={provider}
            provider={provider}
            aria-describedby={buttonDescription}
            isDisabled={busy}
            isPending={pendingProvider === provider}
            onPress={() => onSignIn(provider)}
          >
            {`${loginProviderNames[provider]}で続ける`}
          </SocialProviderButton>
        ))}
      </div>
      {!adminOnly && consentBelowButtons && <LegalNotice id={consentId} />}
      {!adminOnly && <PrivacyLinks newTab />}
    </div>
  );
}
