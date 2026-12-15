<script lang="ts">
  import { supporterServiceName } from "@tetraboard/protocol";
  import { canManage, type SupporterView } from "./supporter.ts";
  import Card from "../ui/Card.svelte";
  import Button from "../ui/Button.svelte";
  import BrandLogo from "../BrandLogo.svelte";
  let { view, retry }: { view: SupporterView; retry?: () => void } = $props();
  const { offer, membership, status } = $derived(view);
  const manage = $derived(canManage(offer));
  const link = "min-h-11 self-start whitespace-normal max-md:w-full";
  function date(until: string, time = false) {
    return new Intl.DateTimeFormat("ja-JP", {
      dateStyle: "long",
      timeStyle: time ? "short" : undefined,
      timeZone: "Asia/Tokyo",
    }).format(new Date(until));
  }
</script>

{#snippet contact()}<a
    class="inline-flex min-h-11 items-center underline"
    href="mailto:support@tetraboard.net"
  >
    お問い合わせ
  </a>{/snippet}
{#if retry}
  {#if status}
    <Card wrapContent={false} class="w-full min-w-0">
      <div class="card__header">
        <h2 class="text-lg font-bold">{supporterServiceName}の申込状況</h2>
      </div>
      <div class="card__content flex flex-col gap-3">
        {#if membership?.active}
          <p role="status">
            サポーターの資格が有効です{membership.until
              ? "（日本時間の" + date(membership.until, true) + "まで）"
              : ""}。
          </p>
          <Button href="/account/supporter" class={link}>{supporterServiceName}の契約管理へ</Button>
        {:else}
          {#if status === "waiting"}<p role="status">
              サポーターの資格をまだ確認できていません。Stripe
              からの通知の反映に数分かかることがあります。
            </p>
          {:else if status === "resume"}<p role="status">申込みを再開できます。</p>
          {:else if status === "confirm"}<p role="status">申込みの画面から申し込めます。</p>
          {:else}<p role="status">まだ確認できていません。</p>
            <Button class={link} onclick={retry}>状態を確認</Button>{/if}
          {#if offer?.action === "resume" || offer?.action === "confirm"}<Button
              class={link}
              href="/supporter"
            >
              {supporterServiceName}の申込みの画面へ
            </Button>{/if}
          {#if status === "checked" && offer?.action === "review"}{@render contact()}{/if}
        {/if}
      </div>
    </Card>
  {/if}
{:else if offer}
  {#if manage}
    {#if membership?.active}<p>
        サポーター{membership.until
          ? "（日本時間の" + date(membership.until) + "まで）"
          : ""}{#if membership.cancelAtPeriodEnd}<span class="ml-2">期間末で解約予定</span>{/if}
      </p>{/if}
    <Button href="/account/supporter" class={link}>{supporterServiceName}の契約管理</Button>
  {/if}
  {#if offer.action === "review"}<div>
      <p>運営の確認待ちです</p>
      {@render contact()}
    </div>{/if}
  {#if !manage && ["link", "finish_registration", "confirm", "resume", "pending"].includes(offer.action)}
    {#if offer.action === "pending"}<p role="status">申込を確認しています</p>{/if}
    <Button
      href="/supporter"
      label="TetraBoard Premiumの案内を見る"
      class="min-h-11 self-start px-3"
    >
      <BrandLogo /><span
        class="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900"
      >
        Premium
      </span>
    </Button>
  {/if}
{/if}
