import type { SupporterOffer } from "@tetraboard/protocol";
import { AppButton, AppButtonLink } from "../../shared/ui/AppButton";
import { AppCard } from "../../shared/ui/AppCard";
import {
  canManageSupporter,
  supporterContact,
  type SupporterMembership,
} from "../supporter/supporterApi";

const jstDate = new Intl.DateTimeFormat("ja-JP", { dateStyle: "long", timeZone: "Asia/Tokyo" });
const jstDateTime = new Intl.DateTimeFormat("ja-JP", {
  dateStyle: "long",
  timeStyle: "short",
  timeZone: "Asia/Tokyo",
});
const linkClasses = "min-h-11 self-start max-md:w-full";
const contact = (
  <a className="inline-flex min-h-11 items-center underline" href={supporterContact}>
    お問い合わせ
  </a>
);

export function SupporterCheckoutStatus({
  offer,
  membership,
  waiting,
  checkStatus,
}: {
  offer: SupporterOffer | null;
  membership: SupporterMembership | null;
  waiting: boolean;
  checkStatus: () => void;
}) {
  return (
    <AppCard className="w-full min-w-0">
      <AppCard.Header>
        <h2 className="text-lg font-bold">今回の申込</h2>
      </AppCard.Header>
      <AppCard.Content className="flex flex-col gap-3">
        {membership?.active ? (
          <>
            <p role="status">
              サポーターの資格が有効です
              {membership.until &&
                `（日本時間の${jstDateTime.format(new Date(membership.until))}まで）`}
              。
            </p>
            <AppButtonLink to="/account/supporter" className={linkClasses}>
              契約管理へ
            </AppButtonLink>
          </>
        ) : waiting ? (
          <p role="status">
            決済の結果を確認しています。Stripe からの通知の反映に数分かかることがあります。
          </p>
        ) : (
          <>
            <p role="status">まだ確認できていません。</p>
            <AppButton className={linkClasses} onPress={checkStatus}>
              状態を確認
            </AppButton>
            {(offer?.action === "resume" || offer?.action === "confirm") && (
              <AppButtonLink to="/supporter" className={linkClasses}>
                申込みの画面へ
              </AppButtonLink>
            )}
            {offer?.action === "review" && contact}
          </>
        )}
      </AppCard.Content>
    </AppCard>
  );
}

export function SupporterNavigation({
  offer,
  membership,
}: {
  offer: SupporterOffer | null;
  membership: SupporterMembership | null;
}) {
  if (!offer) return null;
  const manage = canManageSupporter(offer);
  const details = (
    <AppButtonLink to="/supporter" className={linkClasses}>
      サポーターについて
    </AppButtonLink>
  );
  return (
    <>
      {manage && (
        <>
          {membership?.active && (
            <p>
              サポーター
              {membership.until &&
                `（日本時間の${jstDate.format(new Date(membership.until))}まで）`}
              {membership.cancelAtPeriodEnd && <span className="ml-2">期間末で解約予定</span>}
            </p>
          )}
          <AppButtonLink to="/account/supporter" className={linkClasses}>
            サポーターの契約管理
          </AppButtonLink>
        </>
      )}
      {offer.action === "review" && (
        <div>
          <p>運営の確認待ちです</p>
          {contact}
        </div>
      )}
      {!manage &&
        (offer.action === "link" ||
          offer.action === "finish_registration" ||
          offer.action === "confirm" ||
          offer.action === "resume" ||
          offer.action === "pending") && (
          <>
            {offer.action === "pending" && <p role="status">申込を確認しています</p>}
            {details}
          </>
        )}
    </>
  );
}
