import { gameCatalog, gameIds, type GameId } from "@tetraboard/protocol/games";
import fourGomokuThumbnail from "#lib/assets/games/four-gomoku.jpg";
import fourReversiThumbnail from "#lib/assets/games/four-reversi.jpg";
import fourShogiThumbnail from "#lib/assets/games/four-shogi.jpg";
import gomokuThumbnail from "#lib/assets/games/gomoku.jpg";
import reversiThumbnail from "#lib/assets/games/reversi.jpg";
import shogiThumbnail from "#lib/assets/games/shogi.jpg";

/** 小さいゲームアイコンに使う、サムネイルの一部の切り抜き（CSS の background-position と background-size の幅） */
export type GameIconCrop = { x: string; y: string; size: string };

type GameVisual = {
  /** サムネイルの画像（1200×750） */
  thumbnail: string;
  /** ゲームの色（デザイントークンの CSS 変数）。画像の下地にもなる */
  color: string;
  icon: GameIconCrop;
};

// ゲームを足すときは、ここに見た目を足す（足さないと型の検査で落ちる）。
// 切り抜きの位置は UI のモックの各画面の値。
const gameVisuals = {
  "four-reversi": {
    thumbnail: fourReversiThumbnail,
    color: "var(--tb-game-four-reversi)",
    icon: { x: "45.7%", y: "50%", size: "449%" },
  },
  "four-shogi": {
    thumbnail: fourShogiThumbnail,
    color: "var(--tb-game-four-shogi)",
    icon: { x: "68.7%", y: "30%", size: "682%" },
  },
  reversi: {
    thumbnail: reversiThumbnail,
    color: "var(--tb-game-reversi)",
    icon: { x: "50%", y: "50%", size: "617%" },
  },
  shogi: {
    thumbnail: shogiThumbnail,
    color: "var(--tb-game-shogi)",
    icon: { x: "68.7%", y: "96.6%", size: "682%" },
  },
  gomoku: {
    thumbnail: gomokuThumbnail,
    color: "var(--tb-game-gomoku)",
    icon: { x: "52.1%", y: "50%", size: "784%" },
  },
  "four-gomoku": {
    thumbnail: fourGomokuThumbnail,
    color: "var(--tb-game-four-gomoku)",
    icon: { x: "52.1%", y: "51.5%", size: "784%" },
  },
} as const satisfies Record<GameId, GameVisual>;

export type GameDefinition = {
  id: GameId;
  name: string;
  href: string;
  capacity: 2 | 4;
} & GameVisual;

/** ゲームの名前・人数・行き先（`@tetraboard/protocol/games`）と見た目を合わせた定義。一覧はこれから作る。 */
export function gameDefinition(id: GameId): GameDefinition {
  const { name, lobbyPath, capacity } = gameCatalog[id];
  return { id, name, href: lobbyPath, capacity, ...gameVisuals[id] };
}

/** 全ゲーム。順序はゲーム選択の表示順（`gameIds`）。 */
export const games: readonly GameDefinition[] = gameIds.map(gameDefinition);

/** 小さいゲームアイコンの CSS の background。 */
export function gameIconBackground(game: GameDefinition): string {
  const { x, y, size } = game.icon;
  return `url("${game.thumbnail}") ${x} ${y} / ${size} auto no-repeat, ${game.color}`;
}

/** サムネイルの CSS の background。 */
export function gameThumbnailBackground(game: GameDefinition): string {
  return `url("${game.thumbnail}") center / cover no-repeat, ${game.color}`;
}
