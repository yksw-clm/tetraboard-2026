<script lang="ts">
  import type { GameId } from "@tetraboard/protocol/games";
  import { gameDefinition, gameThumbnailBackground } from "#lib/games.ts";

  // ゲームのカード（紹介ページ・ロビー・ゲーム一覧）。名前・人数・行き先・サムネイルはゲームの定義から出す。
  let { game }: { game: GameId } = $props();

  const definition = $derived(gameDefinition(game));
</script>

<a class="game-card" href={definition.href}>
  <span
    class="thumbnail"
    style:background={gameThumbnailBackground(definition)}
    aria-hidden="true"
  ></span>
  <span class="caption">
    <strong>{definition.name}</strong>
    <span class="capacity">{definition.capacity}人</span>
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
