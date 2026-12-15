<script lang="ts">
  import type { PageProps } from "./$types";
  import type { BadgeNotification } from "@tetraboard/protocol";
  import { badgeToastTitle } from "#lib/notifications/badgeNotificationPresentation.ts";
  import Seo from "#lib/components/Seo.svelte";
  import ActionCard from "#lib/components/ui/ActionCard.svelte";
  import Avatar from "#lib/components/ui/Avatar.svelte";
  import Button from "#lib/components/ui/Button.svelte";
  import Card from "#lib/components/ui/Card.svelte";
  import Chip from "#lib/components/ui/Chip.svelte";
  import GameBadge from "#lib/components/ui/GameBadge.svelte";
  import MatchKindBadge from "#lib/components/ui/MatchKindBadge.svelte";
  import Icon from "#lib/components/ui/Icon.svelte";
  import Popover from "#lib/components/ui/Popover.svelte";
  import Tooltip from "#lib/components/ui/Tooltip.svelte";
  import Toast from "#lib/components/ui/Toast.svelte";
  import Spinner from "#lib/components/ui/Spinner.svelte";
  import Menu from "#lib/components/ui/Menu.svelte";
  import Modal from "#lib/components/ui/Modal.svelte";
  import PageContainer from "#lib/components/ui/PageContainer.svelte";
  import PlayerCard from "#lib/components/ui/PlayerCard.svelte";
  import RadioGroup from "#lib/components/ui/RadioGroup.svelte";
  import SectionHeading from "#lib/components/ui/SectionHeading.svelte";
  import Select from "#lib/components/ui/Select.svelte";
  import Skeleton from "#lib/components/ui/Skeleton.svelte";
  import Switch from "#lib/components/ui/Switch.svelte";
  import Tabs from "#lib/components/ui/Tabs.svelte";
  import TextField from "#lib/components/ui/TextField.svelte";

  // 共通の部品の見本。本番ではサーバーの Worker へ渡す（src/lib/routeGroups.ts の development）。
  let { data }: PageProps = $props();
  const award: BadgeNotification = {
    id: "sample",
    game: "four-shogi",
    badges: [
      { id: "games", tier: 1, previousTier: 0, value: 5 },
      { id: "wins", tier: 1, previousTier: 0, value: 3 },
    ],
  };
  let notice = $state(false);
  let open = $state(false);
  let result = $state("");
  let tab = $state("normal");
  let time = $state("300");
  let mode = $state("singles");
  let enabled = $state(true);
  const menu = [
    { value: "copy", label: "リンクをコピー" },
    { value: "delete", label: "削除" },
  ];
</script>

<Seo
  origin={data.origin}
  indexable={data.indexable}
  title="部品の確認 | TetraBoard"
  description="SvelteKit の画面の共通の部品を確かめるための開発用のページです。"
  path="/_web/dev/components"
  noindex
/>
<PageContainer>
  <div class="mx-auto flex max-w-[560px] flex-col gap-6 py-6">
    <h1>共通の部品</h1>
    <section>
      <SectionHeading title="ボタンとメニュー">
        <Menu
          label="投稿メニュー"
          items={menu}
          onaction={(key) => (result = menu.find((item) => item.value === key)?.label ?? "")}
        >
          {#snippet option(item)}
            {#if item.value === "copy"}<Icon name="copy" />{item.label}{:else}<span
                class="text-danger"
              >
                {item.label}
              </span>{/if}
          {/snippet}
        </Menu>
      </SectionHeading>
      <div class="flex flex-wrap items-center gap-2">
        <Button onclick={() => (open = true)}>ダイアログを開く</Button>
        <Button appearance="secondary">キャンセル</Button>
        <Tooltip label="アイコンをランダムに変更">
          {#snippet children(id)}<Button appearance="quiet" size="compact" describedBy={id}>
              <Icon name="shuffle" />変更
            </Button>{/snippet}
        </Tooltip>
        <Button appearance="danger">削除</Button>
        <Button appearance="secondary" onclick={() => (notice = true)}>通知を表示</Button>
        <Popover label="スタンプを選択">
          {#snippet trigger(id)}<Button appearance="quiet" popovertarget={id}>
              スタンプ
            </Button>{/snippet}
          <div class="grid grid-cols-3 justify-center gap-1">
            {#each ["👍", "👏", "😊"] as stamp}<Button
                appearance="quiet"
                size="compact"
                onclick={() => (result = stamp)}
              >
                {stamp}
              </Button>{/each}
          </div>
        </Popover>
        <Button disabled>保存</Button>
        <Button pending>送信</Button>
        <Button href="/_web/dev/shell" appearance="secondary">共通の殻へ</Button>
      </div>
      <p role="status">{result}</p>
    </section>
    <Card title="入力と選択">
      <div class="flex flex-col gap-4">
        <TextField label="名前" placeholder="てとら" description="10文字以内" maxlength={10} />
        <TextField label="部屋番号" error="5桁の数字を入力してください" value="123" />
        <RadioGroup
          label="対局形式"
          bind:value={mode}
          items={[
            { value: "singles", label: "シングルス" },
            { value: "doubles", label: "ダブルス" },
          ]}
        />
        <Select
          label="持ち時間"
          bind:value={time}
          items={[
            { value: "0", label: "なし", disabled: true },
            { value: "300", label: "5分" },
            { value: "600", label: "10分" },
          ]}
        />
        <Switch label="Premium枠をつける" bind:checked={enabled}>
          <span
            aria-hidden="true"
            class="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900"
          >
            Premium
          </span>
        </Switch>
      </div>
    </Card>
    <div class="flex flex-wrap items-center gap-2">
      <GameBadge game="four-shogi" /><GameBadge game="four-reversi" /><MatchKindBadge
        kind="rated"
      /><MatchKindBadge kind="tournament" />
    </div>
    <Tabs
      label="対局種別"
      bind:value={tab}
      items={[
        { value: "normal", label: "通常対局" },
        { value: "rated", label: "レート戦" },
      ]}
    >
      {#snippet children(value)}
        {#if value === "normal"}
          <div
            class="flex flex-wrap items-center gap-3 [--seat-width:clamp(168px,23cqw,280px)] [--player-height:60px] [@media(max-width:767px)]:[--player-height:48px]"
          >
            <Avatar frame={enabled ? "gold" : undefined} />
            <PlayerCard
              name="てとら"
              host
              connected
              clock={{ text: "03:55", byoyomi: false, urgent: false }}
            >
              {#snippet score()}<Chip
                  class="h-5 py-px px-[5px] text-[10px] font-bold text-[#247c51] bg-[#e3f2e8] rounded-[6px] whitespace-nowrap [@container(max-width:160px)]:text-[8px] [@container(max-width:160px)]:px-[3px]"
                >
                  準備完了
                </Chip>{/snippet}
            </PlayerCard>
          </div>
        {:else}
          <Card compact>
            <Spinner /><Skeleton class="h-4 w-1/2" /><Skeleton class="h-3 w-2/3" />
          </Card>
        {/if}
      {/snippet}
    </Tabs>
    <ActionCard
      icon="plus"
      title="ルームを作る"
      description="ダイアログを開く"
      onclick={() => (open = true)}
    />
  </div>
</PageContainer>
<Modal bind:open title="ルームを作る">
  <TextField label="名前" placeholder="てとら" />
  {#snippet footer()}<Button appearance="secondary" onclick={() => (open = false)}>
      キャンセル
    </Button>{/snippet}
</Modal>

{#if notice}
  <Toast
    title={badgeToastTitle(award)}
    description={{ award, onShown: () => {} }}
    theme="four-shogi"
    polite
    centered
    onclose={() => (notice = false)}
  />
{/if}
