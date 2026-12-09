import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import type { SupporterOffer } from "@tetraboard/protocol";
import { AppButton } from "../../shared/ui/AppButton";
import { AppCard } from "../../shared/ui/AppCard";

export function SupporterTerms({ offer }: { offer: SupporterOffer }) {
  return offer.summary ? (
    <dl className="divide-y divide-line">
      {offer.summary.map(({ label, value }, index) => (
        <div
          key={index}
          className="grid gap-x-4 gap-y-1 py-3 [@media(min-width:768px)]:grid-cols-[9rem_minmax(0,1fr)]"
        >
          <dt className="font-semibold">{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  ) : offer.terms ? (
    <p>{offer.terms}</p>
  ) : null;
}

export function SupporterDocuments({ offer }: { offer: SupporterOffer }) {
  return (
    <ul>
      {offer.documents.map(({ path, label }) => (
        <li key={path}>
          <a
            className="inline-flex min-h-11 items-center underline"
            href={path}
            target="_blank"
            rel="noopener"
          >
            {label}（新しいタブで開きます）
          </a>
        </li>
      ))}
    </ul>
  );
}

export function SupporterBenefits({ offer }: { offer: SupporterOffer }) {
  if (!offer.benefits?.length) return null;
  return (
    <section aria-labelledby="supporter-offer-benefits" className="space-y-2">
      <h2 id="supporter-offer-benefits" className="font-semibold">
        申込時の特典
      </h2>
      <ul className="list-disc space-y-1 pl-5">
        {offer.benefits.map((benefit, index) => (
          <li key={index}>{benefit}</li>
        ))}
      </ul>
    </section>
  );
}

export function SupporterConfirmation({
  offer,
  busy,
  notice,
  consent: { termsAccepted, transferAccepted },
  onConsentChange,
  onBack,
  onSubmit,
}: {
  offer: SupporterOffer;
  busy: boolean;
  notice: ReactNode;
  consent: { termsAccepted: boolean; transferAccepted: boolean };
  onConsentChange: (consent: { termsAccepted: boolean; transferAccepted: boolean }) => void;
  onBack: () => void;
  onSubmit: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const disabledReasonId = useId();
  const accepted = termsAccepted && (!offer.transferConsent || transferAccepted);
  useLayoutEffect(() => heading.current?.focus(), []);

  return (
    <AppCard className="w-full min-w-0">
      <AppCard.Header>
        <h1
          ref={heading}
          tabIndex={-1}
          className="min-w-0 text-2xl font-bold break-keep wrap-anywhere max-[360px]:text-xl"
        >
          {offer.service}の<wbr />
          申込内容の最終確認
        </h1>
      </AppCard.Header>
      <AppCard.Content className="flex flex-col gap-4">
        <SupporterTerms offer={offer} />
        <SupporterBenefits offer={offer} />
        <SupporterDocuments offer={offer} />
        <p>
          次の画面（Stripe）でカード情報を入力し、申込みを確定します。Stripe
          の画面からこのサイトに戻って中止することもできます。
        </p>
        <label className="flex min-h-11 items-center gap-3">
          <input
            className="size-5 shrink-0 accent-primary"
            type="checkbox"
            checked={termsAccepted}
            disabled={busy}
            onChange={(event) =>
              onConsentChange({ termsAccepted: event.target.checked, transferAccepted })
            }
          />
          <span>上記の契約条件と利用規約に同意して申し込みます</span>
        </label>
        {offer.transferConsent && (
          <label className="flex min-h-11 items-center gap-3">
            <input
              className="size-5 shrink-0 accent-primary"
              type="checkbox"
              checked={transferAccepted}
              disabled={busy}
              onChange={(event) =>
                onConsentChange({ termsAccepted, transferAccepted: event.target.checked })
              }
            />
            <span>{offer.transferConsent.text}</span>
          </label>
        )}
        {notice}
        {!accepted && <p id={disabledReasonId}>同意の欄にチェックを入れると進めます。</p>}
        <div className="flex flex-col gap-2 md:flex-row md:flex-wrap">
          <AppButton className="min-h-11" appearance="secondary" isDisabled={busy} onPress={onBack}>
            戻って内容を確かめる
          </AppButton>
          <AppButton className="min-h-11" appearance="quiet" isDisabled={busy} onPress={onBack}>
            申し込まない
          </AppButton>
          <AppButton
            className="order-first min-h-11 w-full md:order-none md:ml-auto md:w-auto"
            aria-describedby={accepted ? undefined : disabledReasonId}
            isDisabled={busy || !accepted}
            onPress={() => {
              if (accepted && !busy) onSubmit();
            }}
          >
            Stripe で支払いへ進む
          </AppButton>
        </div>
      </AppCard.Content>
    </AppCard>
  );
}
