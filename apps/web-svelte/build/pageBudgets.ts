import { routeGroup } from "../src/lib/routeGroups.ts";

/**
 * 初回の JS の予算（KiB、Brotli 品質 11）。上げない（ADR 0026、設計文書の「新しい構成の予算」）。
 * ページの種類は、本番へ出すまとまり（src/lib/routeGroups.ts）と同じにする。
 */
export const pageBudgetsKiB = {
  public: 80,
  account: 100,
  board: 120,
} as const;

export type PageKind = keyof typeof pageBudgetsKiB;

/** SvelteKit のルート ID から、src/lib/routeGroups.ts の表でページの種類を決めます。表にないルートはビルドを失敗させます。 */
export function pageKind(routeId: string): PageKind {
  const group = routeGroup(routeId);
  if (group === undefined)
    throw new Error(`ルート ${routeId} のまとまりが src/lib/routeGroups.ts にありません`);
  // 死活確認と試しのページは、公開ページの予算で数える。
  return group === "always" || group === "development" ? "public" : group;
}
