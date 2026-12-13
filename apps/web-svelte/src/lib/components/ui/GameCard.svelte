<script lang="ts">
  // ゲームのカード（紹介ページ・ロビー・ゲーム一覧）。サムネイルの画像がないときはゲームの色を出す。
  let {
    href,
    name,
    capacity,
    thumbnail,
    color,
  }: {
    href: string;
    name: string;
    capacity: 2 | 4;
    /** サムネイルの画像の URL */
    thumbnail?: string;
    /** ゲームの色（CSS の background。画像の下地にもなる） */
    color: string;
  } = $props();

  const background = $derived(
    thumbnail ? `url("${thumbnail}") center / cover no-repeat, ${color}` : color,
  );
</script>

<a class="game-card" {href}>
  <span class="thumbnail" style:background aria-hidden="true"></span>
  <span class="caption">
    <strong>{name}</strong>
    <span class="capacity">{capacity}人</span>
  </span>
</a>

<style>
  .game-card {
    display: flex;
    flex-direction: column;
    gap: var(--tb-space-2);
    box-sizing: border-box;
    padding: 10px;
    border-radius: var(--tb-radius-card);
    background: var(--tb-color-surface);
    box-shadow: var(--tb-shadow-card);
    color: var(--tb-color-ink);
    text-decoration: none;
    transition:
      transform 0.25s var(--tb-ease-press),
      box-shadow 0.2s;
  }
  .game-card:hover {
    box-shadow: var(--tb-shadow-card-hover);
    color: var(--tb-color-ink);
  }
  .game-card:active {
    transform: scale(0.97);
  }
  .thumbnail {
    display: block;
    aspect-ratio: 16 / 9;
    border-radius: var(--tb-radius-tile);
  }
  .caption {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--tb-space-2);
    padding: 0 4px;
  }
  strong {
    font-size: 15px;
  }
  .capacity {
    flex: none;
    padding: 1px 8px;
    border-radius: var(--tb-radius-pill);
    background: var(--tb-color-bg);
    color: var(--tb-color-ink-muted);
    font-size: 11px;
    font-weight: 700;
  }
  @media (prefers-reduced-motion: reduce) {
    .game-card:active {
      transform: none;
    }
  }
</style>
