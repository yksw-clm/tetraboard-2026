import {
  supporterBadgeConsentText,
  supporterBadgeVisibilityLabel,
  type SupporterBadgeVisibility,
} from "@tetraboard/protocol";
import { useEffect, useRef, useState } from "react";
import { AppButton } from "../../shared/ui/AppButton";
import { writeBadgeVisibility } from "./supporterBadges";

export function SupporterBadgeVisibilitySetting({
  value,
  refresh,
}: {
  value?: SupporterBadgeVisibility | null;
  refresh: () => void;
}) {
  const mutation = useRef<AbortController>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => () => mutation.current?.abort(), []);

  async function change() {
    if (!value || (!value.enabled && !value.intervalId) || mutation.current) return;
    const controller = new AbortController();
    mutation.current = controller;
    setBusy(true);
    setMessage("");
    try {
      await writeBadgeVisibility({ ...value, enabled: !value.enabled }, controller.signal);
      if (!controller.signal.aborted)
        setMessage(value.enabled ? "公開を解除しました。" : "公開設定を保存しました。");
    } catch {
      if (!controller.signal.aborted)
        setMessage("公開設定を保存できませんでした。設定を確認してください。");
    } finally {
      if (!controller.signal.aborted) {
        mutation.current = null;
        setBusy(false);
        refresh();
      }
    }
  }

  if (!value?.intervalId && !value?.enabled && !busy && !message) return null;
  return (
    <section
      aria-label={supporterBadgeVisibilityLabel}
      className="flex min-w-0 flex-col items-start gap-2"
    >
      <p className="m-0 text-sm font-semibold">{supporterBadgeVisibilityLabel}</p>
      <p className="m-0 text-sm text-muted">{supporterBadgeConsentText}</p>
      {(busy || value?.intervalId || value?.enabled) && (
        <AppButton
          appearance="secondary"
          isPending={busy}
          isDisabled={busy}
          onPress={() => void change()}
        >
          {busy ? "保存中" : value?.enabled ? "公開を解除する" : "公開する"}
        </AppButton>
      )}
      {message && (
        <p className="m-0 text-sm" role="status">
          {message}
        </p>
      )}
    </section>
  );
}
