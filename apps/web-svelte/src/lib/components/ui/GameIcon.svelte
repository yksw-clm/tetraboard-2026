<script lang="ts">
  import type { GameId } from "@tetraboard/protocol/games";
  import { gameDefinition, gameIconBackground } from "#lib/games.ts";

  // 小さいゲームアイコン。サムネイルの一部を切り抜いて使う。横にゲーム名を出す前提で、読み上げない。
  let { game, size = 36 }: { game: GameId; size?: number } = $props();

  const background = $derived(gameIconBackground(gameDefinition(game)));
  // モックの角の丸み（14px → 4px、24px → 7px、36px → 10px）に合わせ、大きさの約 28% にする。
  const radius = $derived(`${Math.round(size * 0.28)}px`);
</script>

<span
  class="game-icon"
  style:width="{size}px"
  style:height="{size}px"
  style:border-radius={radius}
  style:background
  aria-hidden="true"
></span>

<style>
  .game-icon {
    display: inline-block;
    flex: none;
  }
</style>
