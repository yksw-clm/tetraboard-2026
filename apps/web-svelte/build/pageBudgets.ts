/**
 * 初回の JS の予算（KiB、Brotli 品質 11）。上げない（ADR 0026、設計文書の「新しい構成の予算」）。
 */
export const pageBudgetsKiB = {
  public: 80,
  account: 100,
  board: 120,
} as const;

export type PageKind = keyof typeof pageBudgetsKiB;

const boardRoutes = [
  /^\/rooms\/[^/]+$/,
  /^\/games\/[^/]+\/practice$/,
  /^\/matches\/[^/]+$/,
  /^\/account\/matches\/[^/]+$/,
  /^\/daily(\/[^/]+)?$/,
];
const accountRoutes = [/^\/login$/, /^\/account(\/.*)?$/, /^\/feedback$/];

/** SvelteKit のルート ID（`/games/[gameId]` など。`(group)` を含んでもよい）からページの種類を決めます。 */
export function pageKind(routeId: string): PageKind {
  const path = routeId.replace(/\/\([^/)]+\)/g, "") || "/";
  if (boardRoutes.some((pattern) => pattern.test(path))) return "board";
  if (accountRoutes.some((pattern) => pattern.test(path))) return "account";
  return "public";
}
