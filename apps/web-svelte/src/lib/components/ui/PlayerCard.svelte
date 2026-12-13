<script lang="ts">
  import Avatar, { type AvatarTone } from "./Avatar.svelte";

  // プレイヤーのカード（対局画面・棋譜）。4 枚とも同じ大きさにする。
  // 名前は 10 文字まで省略しない。「手番」は名前の下、持ち時間の左に出す。
  // PC は 220×64px、compact（スマホ）は 182×52px。
  let {
    name,
    avatarSrc,
    tone = "blue",
    seatColor,
    turn = false,
    clock,
    lowTime = false,
    vacant = false,
    compact = false,
  }: {
    name: string;
    avatarSrc?: string;
    tone?: AvatarTone;
    /** 席の色。アイコンの縁に出す */
    seatColor?: string;
    /** 手番の人。緑の枠と「手番」の印を出す */
    turn?: boolean;
    /** 持ち時間（"03:55" など） */
    clock?: string;
    /** 残り 30 秒を切ったら赤くする */
    lowTime?: boolean;
    /** 空き席（待っている間） */
    vacant?: boolean;
    compact?: boolean;
  } = $props();
</script>

<div class={["player-card", { turn, vacant, compact }]}>
  <Avatar
    size={compact ? 36 : 46}
    src={avatarSrc}
    {tone}
    ring={seatColor ?? (vacant ? undefined : "transparent")}
    {vacant}
  />
  <div class="body">
    <span class="name">{vacant ? "空き席" : name}</span>
    <div class="status">
      {#if turn && !vacant}<span class="turn-badge">手番</span>{/if}
      {#if clock && !vacant}
        <span class={["tb-number", "clock", { low: lowTime }]}>{clock}</span>
      {/if}
    </div>
  </div>
</div>

<style>
  .player-card {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 220px;
    height: 64px;
    flex: none;
    box-sizing: border-box;
    padding: 8px 12px 8px 10px;
    border-radius: 14px;
    background: var(--tb-color-surface);
    box-shadow:
      inset 0 0 0 1.5px var(--tb-color-line-soft),
      0 2px 3px -1.5px rgb(0 20 40 / 8%);
  }
  .turn {
    box-shadow:
      inset 0 0 0 2.5px var(--tb-color-primary),
      0 2px 3px -1.5px rgb(0 20 40 / 8%);
  }
  .vacant {
    background: var(--tb-color-surface-muted);
    box-shadow: inset 0 0 0 1.5px var(--tb-color-line-strong);
  }
  .body {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    line-height: 1.25;
  }
  /* 名前は 1〜10 文字（README の「プロフィール」）。全角 10 文字でも省略・折り返しせずに収まる幅にしている。 */
  .name {
    font-size: 13px;
    font-weight: 700;
    letter-spacing: -0.02em;
    white-space: nowrap;
  }
  .vacant .name {
    color: var(--tb-color-ink-muted);
  }
  .status {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 24px;
  }
  .turn-badge {
    flex: none;
    padding: 0 8px;
    border-radius: var(--tb-radius-pill);
    background: var(--tb-color-selected-bg);
    color: var(--tb-color-selected-ink);
    font-size: 11px;
    font-weight: 700;
    white-space: nowrap;
  }
  .clock {
    margin-left: auto;
    font-size: 20px;
  }
  .low {
    color: var(--tb-color-danger);
  }

  .compact {
    gap: 8px;
    width: 182px;
    height: 52px;
    padding: 6px 10px 6px 8px;
  }
  .compact .name {
    font-size: 11px;
  }
  .compact .status {
    min-height: 20px;
  }
  .compact .turn-badge {
    font-size: 10px;
    padding: 0 6px;
  }
  .compact .clock {
    font-size: 16px;
  }
</style>
