import { useEffect, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { AppPageLoading } from "../../shared/ui/AppPageState";
import { readSupporterMembership } from "../supporter/supporterApi";
import { accountRequestGeneration, isCurrentAccountRequest } from "./accountRequestScope";
import {
  clearSupporterSetupReturn,
  hasSupporterSetupReturn,
  readSupporterSetupReturn,
} from "./supporterCheckoutReturn";

export function SupporterSetupCompletion({
  enabled,
  generation,
  children,
}: {
  enabled: boolean;
  generation?: number;
  children: ReactNode;
}) {
  const [pending, setPending] = useState(hasSupporterSetupReturn);
  const navigate = useNavigate();
  useEffect(() => {
    if (!enabled || !pending) return;
    const controller = new AbortController();
    const expected = generation ?? accountRequestGeneration();
    const current = () => isCurrentAccountRequest(expected, controller.signal);
    void Promise.resolve().then(async () => {
      if (!current()) return;
      const record = readSupporterSetupReturn();
      const membership = record
        ? await readSupporterMembership(controller.signal).catch(() => null)
        : null;
      if (!current()) return;
      const stored = readSupporterSetupReturn();
      if (
        record &&
        stored?.viewerRef === record.viewerRef &&
        stored.startedAt === record.startedAt
      ) {
        clearSupporterSetupReturn();
        if (membership?.viewerRef === record.viewerRef) {
          void navigate("/supporter", { replace: true });
          return;
        }
      }
      setPending(false);
    });
    return () => controller.abort();
  }, [enabled, generation, navigate, pending]);
  return enabled && pending ? (
    <AppPageLoading message="サポーターの状態を確認しています…" />
  ) : (
    children
  );
}
