import { expect, test } from "bun:test";
import { pageKind } from "../build/pageBudgets.ts";

test("ルート ID からページの種類を決める", () => {
  expect(pageKind("/")).toBe("public");
  expect(pageKind("/games/[gameId]")).toBe("public");
  expect(pageKind("/games/four-shogi/rules")).toBe("public");
  expect(pageKind("/tournaments/[id]")).toBe("public");
  expect(pageKind("/login")).toBe("account");
  expect(pageKind("/account/settings")).toBe("account");
  expect(pageKind("/feedback")).toBe("account");
  expect(pageKind("/rooms/[id]")).toBe("board");
  expect(pageKind("/games/[gameId]/practice")).toBe("board");
  expect(pageKind("/matches/[matchId]")).toBe("board");
  expect(pageKind("/account/matches/[matchId]")).toBe("board");
  expect(pageKind("/daily")).toBe("board");
  expect(pageKind("/daily/[number]")).toBe("board");
  expect(pageKind("/(public)/games/[gameId]")).toBe("public");
});
