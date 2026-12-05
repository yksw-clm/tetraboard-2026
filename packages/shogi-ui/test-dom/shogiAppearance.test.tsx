import { afterEach, expect, spyOn, test } from "bun:test";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createInitialState, getLegalActions } from "@tetraboard/four-shogi";
import { FourShogiBoardLayout, type FourShogiBoardLayoutProps } from "../src/FourShogiBoardLayout";
import { ShogiAppearanceProvider } from "../src/ShogiAppearanceProvider";
import { boardImageUrl } from "../src/boardImage";
import { shogiAppearances, shogiAppearanceIds } from "../src/shogiAppearance";
import {
  classicSprites,
  loadShogiSprites,
  shogiImageStore,
  shogiPieceImage,
} from "../src/shogiPieceImages";
import { StaticShogiPiece } from "../src/ShogiPiece";

let root: Root | undefined;
let container: HTMLDivElement;
function render(node: ReactNode) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root!.render(node));
  return container;
}
afterEach(() => {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = undefined;
});

const definitions = {
  king: ["king2", "king2"],
  royalKing: ["king", "king"],
  bishop: ["bishop", "bishop"],
  promotedBishop: ["prom_bishop", "horse"],
  knight: ["knight", "knight"],
  promotedKnight: ["prom_knight", "prom_knight"],
  lance: ["lance", "lance"],
  promotedLance: ["prom_lance", "prom_lance"],
  deadKing: ["dead_king2", "blank"],
  rook: ["rook", "rook"],
  dragon: ["prom_rook", "dragon"],
  gold: ["gold", "gold"],
  silver: ["silver", "silver"],
  promotedSilver: ["prom_silver", "prom_silver"],
  pawn: ["pawn", "pawn"],
  promotedPawn: ["prom_pawn", "prom_pawn"],
} as const;

test.each([...shogiAppearanceIds])("各駒の両向きの画像と出典のファイルが揃う（%s）", async (id) => {
  const sprites = id === "classic" ? classicSprites : await loadShogiSprites(id);
  for (const direction of ["up", "down"] as const) {
    expect(Object.keys(sprites[direction]).sort()).toEqual(Object.keys(definitions).sort());
    for (const kind of Object.keys(definitions) as (keyof typeof definitions)[]) {
      const [classic, extra] = definitions[kind];
      const path =
        id === "classic"
          ? `assets/${direction}/${direction}_${classic}.png`
          : `assets/sets/${id}/${direction === "up" ? "black" : "white"}_${extra}.png`;
      const file = new URL(`../${path}`, import.meta.url);
      expect(await Bun.file(file).exists()).toBe(true);
      expect(sprites[direction][kind]).toEndWith(path);
    }
  }
});

function boardProps(): FourShogiBoardLayoutProps {
  const state = createInitialState({
    mode: "singles",
    players: { south: "s", west: "w", north: "n", east: "e" },
    threePlayerAttackProhibited: false,
  });
  if (state.status !== "playing") throw new Error("初期局面が対局中ではありません");
  const from = { x: 4, y: 4 };
  const to = { x: 4, y: 3 };
  const board = state.board.map((row) => row.slice());
  board[4][4] = { id: 100, side: "south", kind: "rook", promoted: false };
  board[5][1] = { id: 101, side: "west", kind: "pawn", promoted: false };
  const game = {
    ...state,
    status: "playing" as const,
    turn: "south" as const,
    board,
    lastMove: { action: { type: "movePiece" as const, from, to, promote: false } },
    hands: { ...state.hands, south: { ...state.hands.south, pawn: 1 } },
  };
  return {
    game: { ...game, eliminations: [{ side: "west" }] },
    viewerSide: "south",
    revision: "current",
    canPlay: true,
    legalActions: getLegalActions({
      ...state,
      status: game.status,
      turn: game.turn,
      board,
      hands: game.hands,
    }),
    threePlayerAttackForbiddenActions: [
      { type: "movePiece", from, to: { x: 5, y: 5 }, promote: false },
    ],
    playerCards: {},
    checkState: { north: true },
    onAction: () => {},
  };
}

function html(selector: string, element: ParentNode = container) {
  return element.querySelector<HTMLElement>(selector)!;
}
function color(style: "color" | "backgroundColor" | "borderColor", value: string) {
  const element = document.createElement("div");
  element.style[style] = value;
  return element.style[style];
}

test.each([...shogiAppearanceIds])(
  "盤の面・罫線・星・座標と着手の強調を描画する（%s）",
  async (id) => {
    const assetsReady = spyOn(shogiImageStore, "prepare").mockResolvedValue();
    const status = spyOn(shogiImageStore, "getStatus").mockReturnValue("ready");
    try {
      const board = <FourShogiBoardLayout {...boardProps()} />;
      if (id === "classic") render(board);
      else {
        await loadShogiSprites(id);
        await act(async () => {
          container = document.createElement("div");
          document.body.append(container);
          root = createRoot(container);
          root.render(<ShogiAppearanceProvider selected={id}>{board}</ShogiAppearanceProvider>);
        });
        await act(async () => {});
      }

      const appearance = shogiAppearances[id];
      const face = html('[data-testid="shogi-board"]');
      expect(face.style.backgroundColor).toBe(color("backgroundColor", appearance.face));
      if (id === "classic") expect(face.style.backgroundImage).toContain(boardImageUrl);
      else expect(face.style.backgroundImage).toBe("");
      const square = html('[data-square="D4"]');
      const [lines, star] = [...square.children].slice(-2) as HTMLElement[];
      expect(lines!.style.borderColor).toBe(color("borderColor", appearance.lines));
      expect(star!.style.backgroundColor).toBe(color("backgroundColor", appearance.lines));
      expect(html('[data-testid="shogi-coordinates-top"]').style.color).toBe(
        color("color", appearance.coordinates),
      );
      const from = html('[data-last-move="from"] [data-testid="shogi-square-highlight"]');
      expect(from.style.backgroundColor).toBe(color("backgroundColor", appearance.lastFrom.fill));
      expect(from.style.getPropertyValue("--shogi-highlight-border")).toBe(
        appearance.lastFrom.border ?? "",
      );
      const to = html('[data-last-move="to"] [data-testid="shogi-square-highlight"]');
      expect(to.className).toContain("ring-(--shogi-last-to)");
      expect(to.closest(".isolate")!.getAttribute("style")).toContain(appearance.lastTo);
      expect(
        html('[data-check] [data-testid="shogi-square-highlight"]').style.backgroundColor,
      ).toBe(color("backgroundColor", appearance.check.fill));
      const rook = html('[data-square="E5"]');
      act(() => rook.click());
      const selected = html('[data-testid="shogi-square-highlight"]', rook);
      expect(selected.style.backgroundColor).toBe(
        color("backgroundColor", appearance.selection.fill),
      );
      const dot = html('[data-legal-destination] [style*="--shogi-dot-border"]');
      expect(dot.style.backgroundColor).toBe(color("backgroundColor", appearance.legal.fill));
      const forbidden = html('[data-three-player-attack-forbidden] [style*="--shogi-dot-border"]');
      expect(forbidden.style.backgroundColor).toBe(
        color("backgroundColor", appearance.forbidden.fill),
      );
      const eliminated = html('[data-board-piece="1,5"]').parentElement!;
      expect(eliminated.style.opacity).toBe(String(appearance.eliminatedOpacity));
      const image = rook.querySelector("img")!;
      expect(image.getAttribute("src")).toBe(
        (id === "classic" ? classicSprites : await loadShogiSprites(id)).up.rook,
      );
      expect(
        html('[data-testid="shogi-board-layout"]').style.getPropertyValue("--shogi-piece-scale"),
      ).toBe("0.82");
    } finally {
      assetsReady.mockRestore();
      status.mockRestore();
    }
  },
);

test("ルール図の駒は Context なしで標準の画像を参照する", () => {
  const view = render(<StaticShogiPiece kind="king" royalKing direction="down" />);
  expect(view.querySelector("img")!.getAttribute("src")).toBe(
    shogiPieceImage("king", false, false, "down", true).src,
  );
});
