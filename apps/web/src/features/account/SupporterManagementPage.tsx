import { useCallback, useEffect, useRef, useState } from "react";
import { Navigate } from "react-router";
import { supporterServiceName, type SupporterManagement } from "@tetraboard/protocol";
import { supporterSaleTerms20261211 as sale } from "@tetraboard/protocol/supporter-sale-terms";
import { AppButton, AppButtonLink } from "../../shared/ui/AppButton";
import { AppCard } from "../../shared/ui/AppCard";
import { AppPageLoading } from "../../shared/ui/AppPageState";
import { AccountPageShell } from "./AccountPages";
import { matchesSupporterSession } from "../supporter/supporterApi";
import { accountRequestGeneration, isCurrentAccountRequest } from "./accountRequestScope";
import { useAccount } from "./useAccount";

const cancellationPath = "/api/account/supporter/cancel";
const contact = "mailto:support@tetraboard.net";
const jstDate = new Intl.DateTimeFormat("ja-JP", { dateStyle: "long", timeZone: "Asia/Tokyo" });
const jstDateTime = new Intl.DateTimeFormat("ja-JP", {
  dateStyle: "long",
  timeStyle: "short",
  timeZone: "Asia/Tokyo",
});
const jstRenewal = new Intl.DateTimeFormat("ja-JP", {
  dateStyle: "long",
  timeStyle: "medium",
  timeZone: "Asia/Tokyo",
});

export function SupporterManagementPage() {
  const account = useAccount();
  if (account.loading) return <AppPageLoading message="契約情報を読み込んでいます…" />;
  if (account.error)
    return (
      <AccountPageShell>
        <p role="alert">{account.error}</p>
      </AccountPageShell>
    );
  const user = account.user;
  if (!user || user.isGuest) return <Navigate to="/login" replace />;
  if (!user.profileCompleted) return <Navigate to="/account/setup" replace />;
  return (
    <SupporterManagement
      key={`${user.profileId}:${account.identityGeneration}:${account.generation}:${account.sessionViewerRef}`}
    />
  );
}

function SupporterManagement() {
  const {
    user,
    generation,
    sessionViewerRef,
    isConfirmedSession,
    waitForSession,
    refresh,
    recheckSupporterSession,
    acceptSupporterSession,
  } = useAccount();
  const [view, setView] = useState<SupporterManagement | null>(null);
  const [confirmation, setConfirmation] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [held, setHeld] = useState(false);
  const inFlight = useRef<AbortController | null>(null);
  const hold = useCallback(() => {
    setView(null);
    setConfirmation(null);
    setHeld(true);
    setError("契約の状態を取得できませんでした。");
    recheckSupporterSession?.();
  }, [recheckSupporterSession]);
  useEffect(() => {
    const controller = new AbortController();
    const expected = generation ?? accountRequestGeneration();
    const current = () =>
      isCurrentAccountRequest(expected, controller.signal) && isConfirmedSession?.(user) === true;
    void (async () => {
      if (!current()) return;
      if (!sessionViewerRef) {
        await Promise.resolve();
        if (current()) hold();
        return;
      }
      try {
        const response = await fetch(cancellationPath, {
          cache: "no-store",
          signal: controller.signal,
        });
        const data = (await response.json().catch(() => null)) as SupporterManagement | null;
        if (current()) {
          if (!data || !matchesSupporterSession(user, sessionViewerRef, data.viewerRef)) {
            hold();
            return;
          }
          if (!response.ok) throw new Error("Unavailable");
          acceptSupporterSession?.();
          setView(data);
          setHeld(false);
          setError(null);
        }
      } catch {
        if (current()) setError("契約の状態を取得できませんでした。");
      }
    })();
    return () => {
      controller.abort();
      inFlight.current?.abort();
      inFlight.current = null;
    };
  }, [
    revision,
    generation,
    isConfirmedSession,
    user,
    sessionViewerRef,
    hold,
    acceptSupporterSession,
  ]);

  async function send(operation: "cancel" | "portal", token?: string) {
    const expected = generation ?? accountRequestGeneration();
    if (
      inFlight.current ||
      !isCurrentAccountRequest(expected) ||
      isConfirmedSession?.(user) !== true ||
      !view ||
      !matchesSupporterSession(user, sessionViewerRef, view.viewerRef)
    )
      return;
    const controller = new AbortController();
    inFlight.current = controller;
    const current = () =>
      isCurrentAccountRequest(expected, controller.signal) && isConfirmedSession?.(user) === true;
    setBusy(true);
    setError(null);
    try {
      const checking = waitForSession?.(expected);
      if (checking && !(await checking)) return;
      if (!current()) return;
      const response = await fetch(
        operation === "cancel" ? cancellationPath : "/api/account/supporter/portal",
        {
          method: "POST",
          cache: "no-store",
          signal: controller.signal,
          headers: {
            "Content-Type": "application/json",
            ...(operation === "portal" && token ? { "X-Supporter-Confirmation": token } : {}),
          },
          body: JSON.stringify(operation === "cancel" ? { confirmationToken: token } : {}),
        },
      );
      const data = (await response.json().catch(() => null)) as
        | SupporterManagement
        | { url?: string; viewerRef?: string }
        | null;
      if (!current()) return;
      if (!data || !matchesSupporterSession(user, sessionViewerRef, data.viewerRef)) {
        hold();
        return;
      }
      if (!response.ok) throw new Error("Unavailable");
      acceptSupporterSession?.();
      if (operation === "cancel" && "state" in data) {
        setView(data);
        setConfirmation(null);
      } else {
        if (waitForSession?.(expected)) return;
        const url = "url" in data && typeof data.url === "string" ? URL.parse(data.url) : null;
        if (url?.origin !== "https://billing.stripe.com") throw new Error("Invalid URL");
        if (current()) window.location.assign(url.href);
      }
    } catch {
      if (current())
        setError(
          operation === "cancel"
            ? "解約の受付結果を確認できません。状態を確認するか、同じ契約の解約を再試行してください。"
            : "カードの変更を開始できませんでした。",
        );
    } finally {
      if (current()) setBusy(false);
      if (inFlight.current === controller) inFlight.current = null;
    }
  }

  const checkStatus = () => {
    setConfirmation(null);
    if (held) void refresh();
    else setRevision(revision + 1);
  };
  return (
    <AccountPageShell>
      <AppCard>
        <AppCard.Header>
          <h1 className="min-w-0 text-2xl font-bold break-keep wrap-anywhere max-[360px]:text-xl">
            {supporterServiceName}の<wbr />
            契約管理
          </h1>
        </AppCard.Header>
        <AppCard.Content>
          <div className="flex flex-col gap-4">
            {view?.paidThrough && (
              <p>支払い済み期限 {jstDate.format(new Date(view.paidThrough))}</p>
            )}
            {view?.nextRenewalAt && (
              <p>次の更新日時 {jstRenewal.format(new Date(view.nextRenewalAt))}（日本時間）</p>
            )}
            {view?.acceptedAt && (
              <p>サイト受付 {jstDateTime.format(new Date(view.acceptedAt))}（日本時間）</p>
            )}
            {view?.stripeConfirmedAt && (
              <p>
                Stripe での解約反映確認 {jstDateTime.format(new Date(view.stripeConfirmedAt))}
                （日本時間）
              </p>
            )}
            {view?.state === "none" && <p>管理できる契約はありません。</p>}
            {view?.state === "review" && <p>契約を確認するため、運営へお問い合わせください。</p>}
            {view?.state === "pending" && (
              <p role="status">解約の状態を確認中です。同じ契約で再試行できます。</p>
            )}
            {view?.state === "scheduled" && (
              <p role="status">Stripe で期間末の解約予約を確認しました。</p>
            )}
            {view?.state === "ended" && <p role="status">契約の終了を確認しました。</p>}
            {view && view.state !== "none" && (
              <p>
                サポーター資格{" "}
                {view.membership.active && view.membership.until
                  ? `${jstDateTime.format(new Date(view.membership.until))}まで（日本時間）`
                  : "現在は無効"}
              </p>
            )}
            {!confirmation && view && view.state !== "none" && (
              <p>通常解約による日割り返金はありません。</p>
            )}
            {confirmation && (
              <div className="flex flex-col items-start gap-3">
                <h2 className="text-lg font-bold">期間末解約の確認</h2>
                <p>
                  {supporterServiceName}の契約の期間末解約を申し込みます。Stripe
                  の状態は受付後に確認します。
                </p>
                <p>{sale.cancellation}</p>
                <AppButton
                  appearance="danger"
                  isDisabled={busy}
                  onPress={() => void send("cancel", confirmation)}
                >
                  解約を申し込む
                </AppButton>
                <AppButton
                  appearance="quiet"
                  isDisabled={busy}
                  onPress={() => setConfirmation(null)}
                >
                  戻る
                </AppButton>
              </div>
            )}
            {!confirmation && view?.confirmationToken && (
              <AppButton
                appearance="secondary"
                isDisabled={busy}
                onPress={() => setConfirmation(view.confirmationToken ?? null)}
              >
                {view.state === "pending" ? "同じ契約の解約を再試行" : "解約内容を確認"}
              </AppButton>
            )}
            {!confirmation && view?.cardUpdateAvailable && view.cardUpdateToken && (
              <AppButton
                appearance="secondary"
                isDisabled={busy}
                onPress={() => void send("portal", view.cardUpdateToken)}
              >
                カードを変更
              </AppButton>
            )}
            {!view && !error && <p role="status">契約を確認しています…</p>}
            {error && <p role="alert">{error}</p>}
            {(error || view?.state === "pending") && (
              <AppButton appearance="secondary" isDisabled={busy} onPress={checkStatus}>
                状態を確認
              </AppButton>
            )}
            <a className="underline" href={contact}>
              お問い合わせ
            </a>
            <AppButtonLink to="/account" appearance="quiet">
              マイページへ戻る
            </AppButtonLink>
          </div>
        </AppCard.Content>
      </AppCard>
    </AccountPageShell>
  );
}
