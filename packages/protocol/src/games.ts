// 順序はゲーム選択の表示順です。all はゲームIDに含めません。
export const gameIds = [
  "four-reversi",
  "four-shogi",
  "reversi",
  "shogi",
  "gomoku",
  "four-gomoku",
] as const;
export type GameId = (typeof gameIds)[number];
export const defaultGameId = "four-reversi" satisfies GameId;

export const gameScopeIds = ["all", ...gameIds] as const;
export type GameScope = (typeof gameScopeIds)[number];

type GameMetadata = {
  name: string;
  lobbyPath: string;
  rankingsPath: string;
  capacity: 2 | 4;
  hasModes: boolean;
};

export const gameCatalog = {
  "four-reversi": {
    capacity: 4,
    hasModes: true,
    name: "四人リバーシ",
    lobbyPath: "/games/four-reversi",
    rankingsPath: "/games/four-reversi/rankings",
  },
  "four-shogi": {
    capacity: 4,
    hasModes: true,
    name: "四人将棋",
    lobbyPath: "/games/four-shogi",
    rankingsPath: "/games/four-shogi/rankings",
  },
  reversi: {
    name: "リバーシ",
    lobbyPath: "/games/reversi",
    rankingsPath: "/games/reversi/rankings",
    capacity: 2,
    hasModes: false,
  },
  shogi: {
    name: "将棋",
    lobbyPath: "/games/shogi",
    rankingsPath: "/games/shogi/rankings",
    capacity: 2,
    hasModes: false,
  },
  "four-gomoku": {
    name: "四人五目並べ",
    lobbyPath: "/games/four-gomoku",
    rankingsPath: "/games/four-gomoku/rankings",
    capacity: 4,
    hasModes: true,
  },
  gomoku: {
    name: "五目並べ",
    lobbyPath: "/games/gomoku",
    rankingsPath: "/games/gomoku/rankings",
    capacity: 2,
    hasModes: false,
  },
} as const satisfies Record<GameId, GameMetadata>;

export function gameNameWithAlias(game: GameId): string {
  const { name } = gameCatalog[game];
  return game === "reversi" || game === "four-reversi" ? `${name}（オセロ）` : name;
}

export const fourShogiRulesPath = `${gameCatalog["four-shogi"].lobbyPath}/rules`;
export const practiceRoutePath = "/games/:gameId/practice";

export function practicePath(game: GameId): string {
  return `${gameCatalog[game].lobbyPath}/practice`;
}

export function practiceGameForPath(path: string): GameId | undefined {
  const normalized = path.replace(/\/$/, "");
  return gameIds.find((game) => normalized === practicePath(game));
}

export const fourShogiPracticePath = practicePath("four-shogi");

export function isGameId(value: unknown): value is GameId {
  return gameIds.some((id) => id === value);
}

export function isGameScope(value: unknown): value is GameScope {
  return value === "all" || isGameId(value);
}

export function gameCapacity(game: GameId): 2 | 4 {
  return gameCatalog[game].capacity;
}
