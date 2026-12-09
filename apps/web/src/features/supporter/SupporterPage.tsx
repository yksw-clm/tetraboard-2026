import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import {
  supporterServiceName,
  type SupporterCheckoutInput,
  type SupporterOffer,
} from "@tetraboard/protocol";
import { AppButton, AppButtonLink } from "../../shared/ui/AppButton";
import { AppCard } from "../../shared/ui/AppCard";
import { AccountPageShell } from "../account/AccountPageShell";
import { accountRequestGeneration, isCurrentAccountRequest } from "../account/accountRequestScope";
import { saveRegistrationReturn } from "../account/registrationReturn";
import { loginProviderChoices } from "../account/socialProviders";
import {
  saveSupporterCheckoutReturn,
  saveSupporterSetupReturn,
} from "../account/supporterCheckoutReturn";
import { useAccount } from "../account/useAccount";
import { boardPreviewSets } from "./boardPreviewSets";
import {
  matchesSupporterSession,
  readSupporterOffer,
  supporterContact,
  waitForSupporter,
} from "./supporterApi";
import { SupporterBrand } from "./SupporterBrand";
import { SupporterConfirmation, SupporterDocuments, SupporterTerms } from "./SupporterConfirmation";

const destination = { path: "/supporter" };
const failedCheckout = "申込みを開始できませんでした。";
const uncertainCheckout = "結果を確認できません。状態を確認してください。";

const AccountLinkDialog = lazy(async () => ({
  default: (await import("../account/AccountLinkDialog")).AccountLinkDialog,
}));

const previewNames = (
  <ul className="text-sm">
    {boardPreviewSets.map(({ game, sets }) => (
      <li key={game}>
        {game} {sets.map(({ name }) => name).join("、")}
      </li>
    ))}
  </ul>
);

const SupporterBoardPreviews = lazy(() =>
  import("./SupporterBoardPreviews").catch(() => ({ default: () => previewNames })),
);

const currentBenefits = [
  {
    title: "盤と駒・石の着せ替え",
    description:
      "対局や観戦、棋譜で、将棋の盤と駒、リバーシ・五目並べの盤と石を好みのセットに切り替えられます。",
    previews: (
      <Suspense fallback={previewNames}>
        <SupporterBoardPreviews groups={boardPreviewSets} />
      </Suspense>
    ),
  },
  {
    title: "アバターの金色の枠",
    description:
      "サポーターの資格がある間は、初期設定で対局や棋譜、チャット、掲示板、大会、ランキング、公開プロフィールなどのアイコンに金色の枠が付きます。ログインしていない人にも枠が見えます。マイページの「プロフィールを編集」でいつでもオン・オフを切り替えられます。",
  },
  {
    title: "プロフィールのヘッダー画像",
    description:
      "マイページの「プロフィールを編集」で、名前とアイコンの上に好きな画像を設定できます。公開プロフィールではログインしていない人にも表示されます。",
  },
  {
    title: "サポーターバッジと連続月数",
    description:
      "継続期間を確認できた場合、マイページに金色のハートのバッジと連続月数が表示されます。公開プロフィールに表示するかどうかは自分で選べます。",
  },
  {
    title: "共通ヘッダーの Premium 表示",
    description:
      "ログイン中の自分の画面では、サイト上部の TetraBoard ロゴの下に Premium が表示されます。",
  },
];

const currentBenefitsSection = (
  <section aria-labelledby="supporter-current-benefits" className="space-y-3">
    <h2 id="supporter-current-benefits" className="text-lg font-bold">
      現在の特典
    </h2>
    <p className="text-sm leading-relaxed text-ink-secondary">特典は今後も追加予定です。</p>
    <ul
      role="list"
      className="list-none divide-y divide-line rounded-panel border border-solid border-line bg-white px-4 shadow-panel md:px-5"
    >
      {currentBenefits.map(({ title, description, previews }) => (
        <li key={title} className="space-y-1 py-3">
          <h3 className="font-semibold">{title}</h3>
          <p className="text-sm leading-relaxed text-muted">{description}</p>
          {previews}
        </li>
      ))}
    </ul>
  </section>
);

type Notice = { role: "alert" | "status"; message: string };

export function SupporterPage() {
  const { user, identityGeneration } = useAccount();
  return (
    <AccountPageShell layout="profile">
      <SupporterPurchase key={`${user?.profileId ?? "anonymous"}:${identityGeneration}`} />
    </AccountPageShell>
  );
}

function SupporterPurchase() {
  const account = useAccount();
  const navigate = useNavigate();
  const [storedOffer, setOffer] = useState<SupporterOffer>();
  const [readState, setReadState] = useState<"loading" | "rechecking" | "ready" | "error">(
    "loading",
  );
  const [reload, setReload] = useState({ afterProcessing: false });
  const [confirming, setConfirming] = useState(false);
  const [consent, setConsent] = useState({ termsAccepted: false, transferAccepted: false });
  const [linking, setLinking] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [submission, setSubmission] = useState<"sending" | "processing" | null>(null);
  const completedReload = useRef<{ reload: typeof reload; viewerRef?: string } | null>(null);
  const inFlight = useRef<AbortController | null>(null);
  const descriptionHeading = useRef<HTMLHeadingElement>(null);
  const focusDescription = useRef(false);
  const {
    user,
    generation: sessionGeneration,
    sessionViewerRef,
    isConfirmedSession,
    recheckSupporterSession,
    acceptSupporterSession,
  } = account;
  const ready = !account.loading && !account.error && isConfirmedSession?.(user) === true;
  const offer =
    ready && storedOffer && matchesSupporterSession(user, sessionViewerRef, storedOffer.viewerRef)
      ? storedOffer
      : undefined;
  useEffect(() => {
    // 同じ本人の再確認では、同意の対象となった提示版を保持します。
    if (
      !ready ||
      (completedReload.current?.reload === reload &&
        completedReload.current.viewerRef === sessionViewerRef)
    )
      return;
    const controller = new AbortController();
    const generation = sessionGeneration ?? accountRequestGeneration();
    const current = () =>
      isCurrentAccountRequest(generation, controller.signal) && isConfirmedSession?.(user) === true;
    async function loadOffer() {
      const data = await (user && !user.isGuest && !sessionViewerRef
        ? Promise.resolve(null)
        : readSupporterOffer(controller.signal));
      if (!current()) return;
      if (!data || !matchesSupporterSession(user, sessionViewerRef, data.viewerRef)) {
        setOffer(undefined);
        setConfirming(false);
        setNotice(null);
        if (!recheckSupporterSession?.()) setReadState("error");
        else setReadState("loading");
        return;
      }
      if (completedReload.current?.viewerRef !== sessionViewerRef) {
        setConfirming(false);
        setLinking(false);
        setUncertain(false);
        setNotice(null);
      }
      completedReload.current = { reload, viewerRef: sessionViewerRef };
      acceptSupporterSession?.();
      setOffer(data);
      setReadState("ready");
      if (reload.afterProcessing)
        setNotice(
          data.action === "resume"
            ? { role: "status", message: "申込みを再開できます。もう一度お進みください。" }
            : null,
        );
    }
    if (current())
      void loadOffer().catch(() => {
        if (current()) {
          completedReload.current = { reload, viewerRef: sessionViewerRef };
          setOffer(undefined);
          setConfirming(false);
          setReadState("error");
          if (reload.afterProcessing) setNotice(null);
        }
      });
    return () => controller.abort();
  }, [
    ready,
    reload,
    sessionGeneration,
    sessionViewerRef,
    user,
    isConfirmedSession,
    recheckSupporterSession,
    acceptSupporterSession,
  ]);
  useLayoutEffect(() => () => inFlight.current?.abort(), []);
  useLayoutEffect(() => {
    if (!confirming && focusDescription.current) {
      descriptionHeading.current?.focus();
      focusDescription.current = false;
    }
  }, [confirming]);

  function showDescription() {
    focusDescription.current = confirming;
    setConfirming(false);
  }

  function refreshOffer(nextNotice: Notice | null = null, afterProcessing = false) {
    showDescription();
    setNotice(nextNotice);
    setUncertain(false);
    setReadState("loading");
    setReload({ afterProcessing });
  }

  function failCheckout(message = failedCheckout, retryStatus = false) {
    showDescription();
    setNotice({ role: "alert", message });
    setUncertain(retryStatus);
  }

  async function send() {
    if (inFlight.current || !ready || !offer || !user || user.isGuest || !sessionViewerRef) return;
    const generation = account.generation ?? accountRequestGeneration();
    if (
      !isCurrentAccountRequest(generation) ||
      account.isConfirmedSession?.(account.user) === false
    )
      return;
    const { offerVersion, confirmationToken, transferConsent } = offer;
    if (!consent.termsAccepted || (transferConsent && !consent.transferAccepted)) return;
    if (!offerVersion || !confirmationToken) {
      failCheckout();
      return;
    }
    const body: SupporterCheckoutInput = {
      offerVersion,
      confirmationToken,
      termsAccepted: true,
      ...(transferConsent
        ? { transferConsent: { version: transferConsent.version, accepted: true } }
        : {}),
    };

    const controller = new AbortController();
    inFlight.current = controller;
    const current = () => isCurrentAccountRequest(generation, controller.signal);
    let leaving = false;
    setSubmission("sending");
    setNotice(null);
    try {
      const checking = account.waitForSession?.(generation);
      if (checking && !(await checking)) return;
      if (!current()) return;
      const response = await fetch("/api/account/supporter/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
      }).catch(() => null);
      if (!current()) return;
      if (!response) {
        failCheckout(uncertainCheckout, true);
        return;
      }
      const data =
        response.status === 401
          ? null
          : ((await response.json().catch(() => null)) as {
              viewerRef?: unknown;
              url?: unknown;
              code?: unknown;
            } | null);
      if (!current()) return;
      if (
        response.status !== 401 &&
        (typeof data?.viewerRef !== "string" ||
          data.viewerRef !== sessionViewerRef ||
          data.viewerRef !== offer.viewerRef)
      ) {
        refreshOffer();
        setOffer(undefined);
        setReadState(
          recheckSupporterSession?.() || isConfirmedSession?.(user) === false
            ? "rechecking"
            : "error",
        );
        return;
      }
      switch (response.status) {
        case 200: {
          if (account.waitForSession?.(generation)) {
            failCheckout(uncertainCheckout, true);
            return;
          }
          const url = typeof data?.url === "string" ? URL.parse(data.url) : null;
          if (url?.origin !== "https://checkout.stripe.com" || url.protocol !== "https:") {
            failCheckout();
            return;
          }
          const user = account.user;
          if (!user?.profileId || user.isGuest || account.isConfirmedSession?.(user) === false) {
            failCheckout(uncertainCheckout, true);
            return;
          }
          saveSupporterCheckoutReturn(user.profileId, offer.viewerRef);
          window.location.assign(url.href);
          leaving = true;
          return;
        }
        case 202: {
          setSubmission("processing");
          const retryAfter = response.headers.get("Retry-After") ?? "";
          const seconds = /^\d+$/.test(retryAfter) ? Number(retryAfter) : NaN;
          await waitForSupporter(seconds <= 2_147_483 ? seconds * 1000 : 10_000, controller.signal);
          if (current()) refreshOffer(null, true);
          return;
        }
        case 409: {
          const code = data?.code;
          if (code === "closed") {
            refreshOffer({ role: "alert", message: "申込みの受付が終了しました。" });
            return;
          }
          if (code === "confirmation_required") {
            refreshOffer({
              role: "alert",
              message: "条件が更新されたか、確認の期限が切れました。もう一度確認してください。",
            });
            return;
          }
          if (code === "review") {
            refreshOffer();
            return;
          }
          break;
        }
        case 503:
          setNotice({
            role: "alert",
            message: "いまは申込みを開始できません。時間をおいてお試しください。",
          });
          return;
        case 401:
          if (account.recoverUnauthorized) {
            const result = await account.recoverUnauthorized(generation);
            if (!isCurrentAccountRequest(result.generation, controller.signal)) return;
            if (result.status === "signed-out") {
              saveRegistrationReturn(destination, false);
              void navigate("/login", { replace: true });
              leaving = true;
            } else if (result.status === "unavailable") {
              failCheckout();
            }
            return;
          }
          break;
      }
      failCheckout();
    } catch {
      if (current()) failCheckout();
    } finally {
      if (!leaving) {
        inFlight.current = null;
        if (!controller.signal.aborted) setSubmission(null);
      }
    }
  }

  const message = notice && <p role={notice.role}>{notice.message}</p>;
  if (confirming && offer)
    return (
      <SupporterConfirmation
        offer={offer}
        consent={consent}
        onConsentChange={setConsent}
        busy={submission !== null || !ready}
        notice={
          submission === "processing" ? <p role="status">決済画面を準備しています。</p> : message
        }
        onBack={() => {
          setNotice(null);
          showDescription();
        }}
        onSubmit={() => void send()}
      />
    );

  return (
    <div className="grid w-full min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-8">
      <div className="min-w-0 space-y-6">
        <div className="space-y-3">
          <SupporterBrand />
          <h1
            ref={descriptionHeading}
            tabIndex={-1}
            className="text-2xl font-bold break-keep wrap-anywhere max-[360px]:text-xl"
          >
            {supporterServiceName}
          </h1>
          <p className="leading-relaxed">
            月額で TetraBoard
            の運営を応援できる有料サービスです。無料の機能はこれまでどおり使えます。
          </p>
        </div>
        {currentBenefitsSection}
      </div>
      <AppCard className="min-w-0">
        <AppCard.Header>
          <h2 className="text-lg font-bold">申込み</h2>
        </AppCard.Header>
        <AppCard.Content className="flex flex-col gap-4">
          {offer && (
            <>
              {offer.interval === "month" && (
                <p className="text-xl font-bold">
                  月額{offer.amount.toLocaleString("ja-JP")}円（支払総額）
                </p>
              )}
              {offer.benefits && offer.benefits.length > 0 && (
                <section aria-labelledby="supporter-offer-benefits" className="space-y-2">
                  <h3 id="supporter-offer-benefits" className="font-semibold">
                    申込時の特典
                  </h3>
                  <ul className="list-disc space-y-1 pl-5">
                    {offer.benefits.map((benefit, index) => (
                      <li key={index}>{benefit}</li>
                    ))}
                  </ul>
                </section>
              )}
              <SupporterTerms offer={offer} />
              <SupporterDocuments offer={offer} />
            </>
          )}
          {message}
          {account.error || readState === "error" ? (
            <>
              <p role="alert">状態を確認できませんでした。</p>
              <AppButton
                className="min-h-11"
                onPress={() => {
                  refreshOffer();
                  if (account.error || (user && !user.isGuest && !offer)) void account.refresh();
                }}
              >
                再試行
              </AppButton>
            </>
          ) : readState === "rechecking" ? (
            <p role="status">アカウントを確認しています。</p>
          ) : !ready || readState === "loading" ? (
            <p role="status">{supporterServiceName}の申込状況を確認しています…</p>
          ) : uncertain ? (
            <AppButton className="min-h-11" onPress={() => refreshOffer()}>
              状態を確認
            </AppButton>
          ) : offer ? (
            <SupporterOfferAction
              offer={offer}
              setupPath={
                account.user?.profileCompleted ? "/account?guestMerge=1" : "/account/setup"
              }
              onLink={() => setLinking(true)}
              onConfirm={() => {
                setNotice(null);
                setConsent({ termsAccepted: false, transferAccepted: false });
                setConfirming(true);
              }}
              onRefresh={() => refreshOffer()}
            />
          ) : null}
          {linking && (
            <Suspense fallback={<p role="status">連携画面を読み込んでいます…</p>}>
              <AccountLinkDialog
                destination={destination}
                analyticsEntry="account-link"
                feature={`${supporterServiceName}の申込み`}
                onClose={() => setLinking(false)}
              />
            </Suspense>
          )}
        </AppCard.Content>
      </AppCard>
    </div>
  );
}

function SupporterOfferAction({
  offer,
  setupPath,
  onLink,
  onConfirm,
  onRefresh,
}: {
  offer: SupporterOffer;
  setupPath: string;
  onLink: () => void;
  onConfirm: () => void;
  onRefresh: () => void;
}) {
  const management = (
    <AppButtonLink className="min-h-11 whitespace-normal" to="/account/supporter">
      {supporterServiceName}の契約管理へ
    </AppButtonLink>
  );
  switch (offer.action) {
    case "link":
      return (
        <>
          <p>
            {supporterServiceName}の申込みには、{loginProviderChoices()}
            との連携が必要です。ゲストで遊んだ記録は引き継げます。
          </p>
          <AppButton
            className="min-h-11"
            aria-label={`連携して申し込む（${supporterServiceName}）`}
            onPress={onLink}
          >
            連携して申し込む
          </AppButton>
        </>
      );
    case "finish_registration":
      return (
        <>
          <p>
            申込みの前に、プロフィールの設定（またはゲストの記録の引き継ぎの確認）を終えてください。
          </p>
          <AppButtonLink
            className="min-h-11"
            appearance="primary"
            to={setupPath}
            onClick={() => saveSupporterSetupReturn(offer.viewerRef)}
          >
            設定を続ける
          </AppButtonLink>
        </>
      );
    case "resume":
    case "confirm":
      return (
        <>
          {offer.action === "resume" && <p>前回の申込を再開できます。</p>}
          <AppButton
            className="min-h-11"
            aria-label={`${supporterServiceName}の申込内容を確認する`}
            onPress={onConfirm}
          >
            申込内容を確認する
          </AppButton>
        </>
      );
    case "pending":
      return (
        <>
          <p role="status">
            申込みの状態を確認しています。しばらくしてから状態を確認してください。
          </p>
          <AppButton className="min-h-11" onPress={onRefresh}>
            状態を確認
          </AppButton>
        </>
      );
    case "manage":
      return (
        <>
          <p>管理できる契約があります。</p>
          {management}
        </>
      );
    case "review":
      return (
        <>
          <p role="status">
            申込みの内容を運営が確認しています。お手数ですが、お問い合わせください。
          </p>
          <a className="inline-flex min-h-11 items-center underline" href={supporterContact}>
            お問い合わせ
          </a>
          {offer.managementAvailable && management}
        </>
      );
    case "closed":
      return <p>現在、{supporterServiceName}の申込みを受け付けていません。</p>;
  }
}
