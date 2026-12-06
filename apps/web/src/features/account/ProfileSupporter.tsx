import {
  supporterServiceName,
  type SupporterMembership,
  type SupporterOffer,
} from "@tetraboard/protocol";
import { Description, Label, Switch } from "@heroui/react";
import { Link } from "react-router";
import { AppButton, AppButtonLink } from "../../shared/ui/AppButton";
import { AppCard } from "../../shared/ui/AppCard";
import { boardPreviewSets } from "../supporter/boardPreviewSets";
import { canManageSupporter, supporterContact } from "../supporter/supporterApi";
import { SupporterBoardPreview } from "../supporter/SupporterBoardPreview";
import { SupporterBrand } from "../supporter/SupporterBrand";
import type { useSupporterAvatarFrame } from "./useSupporterAvatarFrame";

const jstDate = new Intl.DateTimeFormat("ja-JP", { dateStyle: "long", timeZone: "Asia/Tokyo" });
const jstDateTime = new Intl.DateTimeFormat("ja-JP", {
  dateStyle: "long",
  timeStyle: "short",
  timeZone: "Asia/Tokyo",
});
const linkClasses = "min-h-11 self-start whitespace-normal max-md:w-full";
const contact = (
  <a className="inline-flex min-h-11 items-center underline" href={supporterContact}>
    お問い合わせ
  </a>
);

export function SupporterCheckoutStatus({
  offer,
  membership,
  checkoutStatus,
  checkStatus,
}: {
  offer: SupporterOffer | null;
  membership: SupporterMembership | null;
  checkoutStatus: "waiting" | "resume" | "confirm" | "checked";
  checkStatus: () => void;
}) {
  return (
    <AppCard className="w-full min-w-0">
      <AppCard.Header>
        <h2 className="text-lg font-bold">{supporterServiceName}の申込状況</h2>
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
              {supporterServiceName}の契約管理へ
            </AppButtonLink>
          </>
        ) : (
          <>
            {checkoutStatus === "waiting" ? (
              <p role="status">
                サポーターの資格をまだ確認できていません。Stripe
                からの通知の反映に数分かかることがあります。
              </p>
            ) : checkoutStatus === "resume" ? (
              <p role="status">申込みを再開できます。</p>
            ) : checkoutStatus === "confirm" ? (
              <p role="status">申込みの画面から申し込めます。</p>
            ) : (
              <>
                <p role="status">まだ確認できていません。</p>
                <AppButton className={linkClasses} onPress={checkStatus}>
                  状態を確認
                </AppButton>
              </>
            )}
            {(offer?.action === "resume" || offer?.action === "confirm") && (
              <AppButtonLink to="/supporter" className={linkClasses}>
                {supporterServiceName}の申込みの画面へ
              </AppButtonLink>
            )}
            {checkoutStatus === "checked" && offer?.action === "review" && contact}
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
            {supporterServiceName}の契約管理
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
            <SupporterIntroLink />
          </>
        )}
    </>
  );
}

function SupporterIntroLink() {
  return (
    <Link
      to="/supporter"
      aria-label={`${supporterServiceName}について 特典を見る`}
      className="grid min-w-0 gap-3 rounded-panel border border-solid border-line bg-white p-4 text-ink no-underline shadow-panel hover:border-brand focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus md:p-5 lg:grid-cols-[minmax(0,1fr)_23rem] lg:gap-x-8"
    >
      <SupporterBrand />
      <div className="space-y-1">
        <h2 className="text-lg font-bold wrap-anywhere">
          プレミアムサポーター<span className="inline-block">について</span>
        </h2>
        <p className="text-sm leading-relaxed text-muted">
          TetraBoard
          の運営を月額で応援しながら、盤面やプロフィールを自分好みにできます。特典は今後も追加予定です。
        </p>
      </div>
      <div className="grid max-w-72 grid-cols-3 gap-2 text-center text-[11px] leading-tight min-[390px]:text-xs lg:col-start-2 lg:row-span-3 lg:row-start-1 lg:max-w-none lg:self-center">
        {boardPreviewSets.map(({ game, sets: [preview] }) => (
          <div key={game} className="grid min-w-0 content-start gap-1">
            <p className="font-semibold">{game}</p>
            <SupporterBoardPreview {...preview} />
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-3 lg:contents">
        <ul className="flex min-w-0 list-disc flex-wrap gap-x-7 gap-y-1 pl-5 text-sm leading-relaxed marker:text-amber-700 lg:col-start-1">
          <li>盤と駒・石の着せ替え</li>
          <li>アバターの金色の枠</li>
          <li>プロフィールのヘッダー画像</li>
        </ul>
        <span className="text-sm font-semibold text-brand underline underline-offset-4 lg:col-start-2 lg:row-start-4 lg:justify-self-end">
          特典を見る <span aria-hidden="true">→</span>
        </span>
      </div>
    </Link>
  );
}

export function SupporterAvatarFrameSetting({
  available,
  enabled,
  saving,
  loadFailed,
  saveStatus,
  retry,
  save,
}: ReturnType<typeof useSupporterAvatarFrame>) {
  if (loadFailed)
    return (
      <div className="flex w-full flex-col items-start gap-2">
        <p role="status">金色の枠の設定を読み込めませんでした。</p>
        <AppButton type="button" appearance="secondary" onPress={retry}>
          再試行
        </AppButton>
      </div>
    );
  if (!available) return null;
  return (
    <div className="flex w-full min-w-0 max-w-[560px] flex-col gap-2">
      <Switch
        aria-label="Premium枠をつける"
        isSelected={enabled}
        isReadOnly={saving}
        onChange={(enabled) => void save(enabled)}
        className="w-full [--switch-control-bg-checked:var(--color-brand)] [--switch-control-bg-checked-hover:var(--color-brand-hover)] data-[readonly=true]:[--cursor-interactive:default]"
      >
        <Switch.Content className="w-full min-h-12 justify-between gap-2 rounded-control text-sm">
          <span className="flex items-center gap-2">
            <Label className="text-ink [@media(max-width:359px)]:text-[13px]">
              Premium枠をつける
            </Label>
            <span
              aria-hidden="true"
              className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900"
            >
              Premium
            </span>
          </span>
          <Switch.Control className={saving ? "opacity-50" : undefined}>
            <Switch.Thumb />
          </Switch.Control>
        </Switch.Content>
        <Description className="ps-0 text-sm leading-relaxed text-muted">
          オンの間は、ログインしていない人を含め、対局や棋譜、チャット、掲示板、大会、ランキング、公開プロフィールなどのアイコンに金色の枠が付き、サポーターであることが分かります。
        </Description>
      </Switch>
      {saveStatus && (
        <p className="text-sm" role="status">
          {saveStatus === "failed"
            ? "設定を保存できませんでした。"
            : enabled
              ? "金色の枠を表示しています。ほかの人にも見えます。"
              : "金色の枠を表示していません。"}
        </p>
      )}
    </div>
  );
}
