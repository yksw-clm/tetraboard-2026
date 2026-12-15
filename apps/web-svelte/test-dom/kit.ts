import { mock } from "bun:test";

// Bun は同じプロセス内で最初のモックの export を使うため、どのテストからも同じ名前を公開する。
export function mockKit(
  page: object,
  navigation: {
    goto: (...args: never[]) => Promise<void>;
    beforeNavigate?: (...args: never[]) => void;
    afterNavigate?: (...args: never[]) => void;
    refreshAll?: () => Promise<void>;
  },
) {
  mock.module("$app/paths", () => ({
    match: async (url: URL) => ({
      id: url.pathname.startsWith("/games/") ? "/games/[gameId=lobbyGame]" : url.pathname,
    }),
  }));
  mock.module("$app/state", () => ({ page, navigating: {} }));
  mock.module("$app/navigation", () => ({
    beforeNavigate() {},
    afterNavigate() {},
    async refreshAll() {},
    ...navigation,
  }));
}
