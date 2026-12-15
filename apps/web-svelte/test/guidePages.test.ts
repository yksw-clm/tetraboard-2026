import { expect, test } from "bun:test";
import { defaultGameId } from "@tetraboard/protocol/games";
import { pageShell } from "../src/lib/pageShell.ts";
import { load as loadRules } from "../src/routes/games/four-shogi/rules/+page.ts";
import { load as loadGuide } from "../src/routes/how-to-play/+page.ts";

test("ルールは四人将棋のテーマと初期ナビを使い、本文側で背景と main を描画する", () => {
  expect(pageShell(loadRules().shell)).toEqual({
    homeLabel: "TetraBoard ホーム",
    theme: "four-shogi",
    background: "none",
    initialNavigation: "four-shogi",
    ownMain: true,
    footer: false,
  });
});

test("遊び方ガイドは既定ゲームの初期ナビを使い、本文側で main とフッターを描画する", () => {
  expect(pageShell(loadGuide().shell)).toEqual({
    homeLabel: "TetraBoard ホーム",
    theme: "default",
    background: "page",
    initialNavigation: defaultGameId,
    ownMain: true,
    footer: false,
  });
});
