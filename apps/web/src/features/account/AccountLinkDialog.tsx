import type { RegistrationEntry } from "@tetraboard/protocol";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { AppDialog } from "../../shared/ui/AppDialog";
import { AppButton } from "../../shared/ui/AppButton";
import type { AppTheme } from "../../shared/ui/appTheme";
import type { RegistrationDestination } from "./registrationReturn";
import { SocialSignInButtons } from "./SocialSignInButtons";
import { useSocialSignIn, type SocialProvider } from "./useSocialSignIn";
import { loginProviderChoices } from "./socialProviders";

export function AccountLinkDialog({
  feature,
  title = "アカウントを連携しよう",
  introduction,
  analyticsEntry = "account-link",
  theme = "default",
  destination,
  beforeSignIn,
  beforeSignInNotice,
  canSignIn,
  cancelLabel = "あとで",
  onClose,
  onBusyChange,
}: {
  feature?: string;
  title?: string;
  introduction?: ReactNode;
  analyticsEntry?: RegistrationEntry;
  theme?: AppTheme;
  destination?: RegistrationDestination;
  beforeSignIn?: () => Promise<void>;
  beforeSignInNotice?: string;
  canSignIn?: () => boolean;
  cancelLabel?: string;
  onClose: () => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const signIn = useSocialSignIn(analyticsEntry);
  const [preparing, setPreparing] = useState(false);
  const [provider, setProvider] = useState<SocialProvider | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const requestVersion = useRef(0);
  const submitting = useRef(false);
  const busy = preparing || signIn.busy;
  useLayoutEffect(
    () => () => {
      requestVersion.current++;
    },
    [],
  );
  useEffect(() => {
    onBusyChange?.(busy);
    return () => onBusyChange?.(false);
  }, [busy, onBusyChange]);
  async function start(nextProvider: SocialProvider) {
    if (busy || submitting.current || canSignIn?.() === false) return;
    submitting.current = true;
    signIn.trackEntry();
    const version = ++requestVersion.current;
    setPreparing(true);
    setProvider(nextProvider);
    setMessage(null);
    try {
      await beforeSignIn?.();
      if (version !== requestVersion.current) return;
      await signIn.start(nextProvider, destination, undefined, canSignIn);
    } catch (error) {
      if (version === requestVersion.current)
        setMessage(error instanceof Error ? error.message : "連携の準備ができませんでした。");
    } finally {
      if (version === requestVersion.current) {
        submitting.current = false;
        setPreparing(false);
        setProvider(null);
      }
    }
  }
  return (
    <AppDialog title={title} size="compact" theme={theme} busy={busy} onClose={onClose}>
      <div className="flex flex-col gap-4">
        {introduction ?? (
          <>
            <p className="text-sm leading-relaxed">
              {feature
                ? `${feature}は、${loginProviderChoices()}と連携すると利用できます。`
                : "連携すると、別の端末でも同じアカウントで遊べます。"}
            </p>
            <p className="text-sm text-muted">ゲストで遊んだ記録を引き継げます。</p>
          </>
        )}
        {beforeSignInNotice && <p className="text-sm font-semibold">{beforeSignInNotice}</p>}
        <SocialSignInButtons
          busy={busy}
          pendingProvider={provider ?? signIn.pendingProvider}
          consentBelowButtons
          onSignIn={(next) => void start(next)}
        />
        {(message || signIn.message) && (
          <p role="alert" className="text-sm text-danger">
            {message || signIn.message}
          </p>
        )}
        <AppButton type="button" appearance="quiet" isDisabled={busy} onPress={onClose}>
          {cancelLabel}
        </AppButton>
      </div>
    </AppDialog>
  );
}
