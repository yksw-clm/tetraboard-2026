<script lang="ts">
  import { useBoardAppearance } from "./boardAppearance.svelte.ts";
  import type { Snippet } from "svelte";
  import type { Room } from "@tetraboard/protocol";
  import { gameCatalog } from "@tetraboard/protocol/games";
  import { gameThemes } from "#lib/appTheme.ts";
  import Card from "../ui/Card.svelte";
  import Chip from "../ui/Chip.svelte";
  import Icon from "../ui/Icon.svelte";
  import Button from "../ui/Button.svelte";
  import { formatClock } from "./presentation.ts";
  let {
    localCpuLevel,
    settingsDisabled = false,
    roomId,
    heading = "ルーム情報",
    roomName,
    settings,
    children,
  }: {
    localCpuLevel?: 1 | 2;
    settingsDisabled?: boolean;
    roomId?: string;
    heading?: string;
    roomName?: string;
    settings: Room["settings"];
    children: Snippet;
  } = $props();
  let open = $state(false);
  const appearance = useBoardAppearance();
  $effect(() => {
    appearance?.setSettingsOpen(open);
    return () => appearance?.setSettingsOpen(false);
  });
</script>

<Card
  compact
  wrapContent={false}
  class="[@media(max-width:1279px)]:max-w-[720px] [@media(max-width:1279px)]:mx-auto"
>
  <div class="flex justify-between items-center gap-3">
    <h1 class="text-base font-[750] min-w-0 whitespace-pre-wrap wrap-anywhere">{heading}</h1>
    <div class="flex shrink-0 items-center gap-2 whitespace-nowrap">
      {#if roomId !== undefined}
        <Chip
          wrapLabel={false}
          class="bg-surface-muted text-ink-secondary text-xs font-bold tracking-[0.04em]"
        >
          #{roomId}
        </Chip>
      {/if}
      <Button
        label="表示・サウンド設定"
        disabled={settingsDisabled}
        appearance="quiet"
        expanded={open}
        size="compact"
        class="size-6! min-h-0! min-w-0! p-0! rounded-md!"
        onclick={() => (open = true)}
      >
        <Icon name="preferences" />
      </Button>
    </div>
  </div>
  {#if roomName}<p class="text-sm font-semibold wrap-anywhere">{roomName}</p>{/if}
  <dl
    class={`grid grid-cols-2 py-1 px-[10px] border border-solid rounded-[18px] [&>div]:flex [&>div]:items-center [&>div]:gap-2 [&>div]:p-1 [&>div]:min-w-0 [&>div>svg]:box-content [&>div>svg]:p-[7px] [&>div>svg]:rounded-control [&>div>svg]:text-brand [&>div>svg]:size-[18px] [&_dt]:text-muted [&_dt]:text-[10px] [&_dt]:font-[650] [&_dd]:text-xs [&_dd]:font-bold [&>div:nth-child(odd)]:border-r [&>div:nth-child(odd)]:border-solid [&>div:nth-child(odd)]:border-line [&>div:nth-child(even)]:pl-[10px] [&>div:nth-child(-n+2)]:border-b [&>div:nth-child(-n+2)]:border-solid [&>div:nth-child(-n+2)]:border-line ${settings.game === "gomoku" || settings.game === "four-gomoku" ? "bg-surface-muted border-line [&>div>svg]:bg-surface-hover" : settings.game === "four-shogi" ? "bg-[#fffaf0] border-[#eee4cd] [&>div>svg]:bg-[#fff0c9]" : "bg-[#f9fbf9] border-[#e8eee8] [&>div>svg]:bg-[#edf5ef]"}`}
  >
    <div>
      <Icon name="board" />
      <div>
        <dt>ゲーム名</dt>
        <dd>{gameCatalog[settings.game].name}</dd>
      </div>
    </div>
    {#if gameCatalog[settings.game].hasModes}
      <div>
        <Icon name="user" />
        <div>
          <dt>対局形式</dt>
          <dd>{settings.mode === "singles" ? "シングルス" : "ダブルス"}</dd>
        </div>
      </div>
    {/if}

    {#if localCpuLevel}
      <div>
        <Icon name="robot" />
        <div>
          <dt>CPUレベル</dt>
          <dd>CPU Lv{localCpuLevel}</dd>
        </div>
      </div>
    {:else}
      {#each [{ label: "持ち時間", ms: settings.timeControl.mainTimeMs }, { label: "秒読み", ms: settings.timeControl.byoyomiMs }] as { label, ms }}
        <div>
          <Icon name="clock" />
          <div>
            <dt>{label}</dt>
            <dd>{ms ? formatClock(ms) : "なし"}</dd>
          </div>
        </div>
      {/each}{/if}
  </dl>
  {#if settings.game === "gomoku"}<p class="text-xs text-muted">
      禁手ルール：{settings.forbiddenRules ? "ON" : "OFF"}
    </p>{/if}
  {#if settings.game === "four-shogi"}<p class="text-xs text-muted">
      三人攻撃禁止：{settings.threePlayerAttackProhibited ? "ON" : "OFF"}
    </p>{/if}
  {@render children()}
</Card>
{#if open}
  {#await import("../BrowserSettings.svelte") then { default: Settings }}
    <Settings
      theme={gameThemes[settings.game]}
      onclose={() => (open = false)}
      showStampSetting={localCpuLevel === undefined}
      showAppearance={appearance?.available}
    >
      {#if appearance?.available}
        {#await import("./BoardAppearanceChoices.svelte") then { default: Choices }}<Choices
            {appearance}
          />{/await}
      {/if}
    </Settings>
  {/await}
{/if}
