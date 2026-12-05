import { expect, mock, test } from "bun:test";
import { useState } from "react";
import type { Position } from "@tetraboard/gomoku";
import { fourGomokuMatchDetailSchema, publicGomokuMatchDetailSchema } from "@tetraboard/protocol";
import fourArchive from "../../../test-fixtures/matches/four-gomoku-singles-ranked.json";
import twoArchive from "../../../test-fixtures/matches/gomoku-on-five.json";
import { GomokuBoard } from "../src/features/room/GomokuBoard";
import { fourGomokuReplayFrames } from "../src/features/room/fourGomokuReplay";
import GomokuAppearanceChoices from "../src/shared/ui/GomokuAppearanceChoices";
import { act, render } from "./harness";

const twoPlayerGame = publicGomokuMatchDetailSchema.parse(twoArchive.detail).game;
const fourDetail = fourGomokuMatchDetailSchema.parse(fourArchive.detail);
const fourFrames = fourGomokuReplayFrames({ ...fourDetail, players: fourDetail.participants });

function stoneStyle(stone: Element) {
  const fill = stone.getAttribute("fill")!;
  const gradientId = /^url\(#(.+)\)$/.exec(fill)?.[1];
  const gradient = [...stone.closest("svg")!.querySelectorAll("defs [id]")].find(
    (gradient) => gradient.id === gradientId,
  );
  return {
    fill: gradient
      ? [...gradient.querySelectorAll("stop")].map((stop) => stop.getAttribute("stop-color"))
      : fill,
    highlightPosition: gradient ? [gradient.getAttribute("cx"), gradient.getAttribute("cy")] : null,
    edge: stone.getAttribute("stroke"),
    width: stone.getAttribute("stroke-width"),
    radius: stone.getAttribute("r"),
  };
}

const looks = [
  {
    id: "classic",
    face: "#e7c48c",
    line: "#72502e",
    coordinates: "#4a321d",
    winning: "#7c3aed",
    fills: [
      ["#555", "#171717"],
      ["#fff", "#e5e5e5"],
      ["#ff7777", "#b91c1c"],
      ["#72b3ff", "#1d4ed8"],
    ],
    edges: ["#171717", "#a89880", "#171717", "#171717"],
    edgeWidth: "0.025",
  },
  {
    id: "celadon",
    face: "#c7ded1",
    line: "#466354",
    coordinates: "#253d35",
    winning: "#5922a3",
    fills: ["#263238", "#fffaf1", "#a12e30", "#244e88"],
    edges: ["#182925", "#4a5f54", "#651d22", "#163859"],
    edgeWidth: "0.025",
  },
  {
    id: "indigo",
    face: "#20364c",
    line: "#8ba6b4",
    coordinates: "#d4e0e4",
    winning: "#ffdb77",
    fills: [
      ["#445262", "#131b26"],
      ["#ffffff", "#e2eaf0"],
      ["#ca5656", "#891f2e"],
      ["#457cba", "#214677"],
    ],
    edges: ["#c2d1d8", "#f7fafb", "#ffc1b9", "#bcdeff"],
    edgeWidth: "0.05",
  },
];

test.each(looks)("$id の二人・四人の盤、座標、石、五連、最終手と見本を描画する", (look) => {
  const place = mock((_position: Position) => {});
  const view = render(
    <>
      <GomokuAppearanceChoices selected={look.id} onSelect={() => {}} />
      <GomokuBoard
        game={twoPlayerGame}
        appearance={look.id}
        canPlay={false}
        onPlaceStone={place}
        label="二人"
      />
      <GomokuBoard
        game={fourFrames[16].game}
        appearance={look.id}
        rotation={1}
        canPlay
        onPlaceStone={place}
        label="四人"
      />
      <GomokuBoard
        game={fourFrames[17].game}
        appearance={look.id}
        canPlay={false}
        onPlaceStone={place}
        label="四人の五連完成"
      />
    </>,
  );
  const two = view.querySelector('[aria-label="二人"]')!;
  const four = view.querySelector('[aria-label="四人"]')!;
  const completedFour = view.querySelector('[aria-label="四人の五連完成"]')!;
  const preview = view.querySelector(`label:has(input[value="${look.id}"]) svg`)!;

  for (const drawing of [two.querySelector("svg")!, four.querySelector("svg")!, preview]) {
    expect(drawing.getAttribute("aria-hidden")).toBe("true");
    expect(drawing.querySelector("rect")!.getAttribute("fill")).toBe(look.face);
    expect(
      drawing.querySelectorAll(`path[stroke="${look.line}"][stroke-width="0.025"]`),
    ).toHaveLength(15);
    expect(drawing.querySelectorAll(`circle[r="0.08"][fill="${look.line}"]`)).toHaveLength(5);
  }
  expect(two.querySelectorAll(`text[fill="${look.coordinates}"]`)).toHaveLength(30);
  expect([...two.querySelectorAll("text")].slice(0, 4).map((text) => text.textContent)).toEqual([
    "A",
    "1",
    "B",
    "2",
  ]);
  expect(four.querySelectorAll(`text[fill="${look.coordinates}"]`)).toHaveLength(30);
  expect([...four.querySelectorAll("text")].slice(0, 4).map((text) => text.textContent)).toEqual([
    "15",
    "A",
    "14",
    "B",
  ]);
  expect(view.querySelector("img")).toBeNull();

  const sampleStones = preview.querySelectorAll('circle[r="0.43"]');
  expect(sampleStones).toHaveLength(4);
  for (const [index, row] of [0, 2, 4, 6].entries()) {
    const stone = four.querySelector(`[data-board-piece="0,${row}"] > circle`)!;
    expect(stoneStyle(stone)).toEqual({
      fill: look.fills[index],
      highlightPosition: look.id === "celadon" ? null : ["30%", "25%"],
      edge: look.edges[index],
      width: look.edgeWidth,
      radius: "0.43",
    });
    expect(stoneStyle(sampleStones[index])).toEqual(stoneStyle(stone));
  }
  const twoStones = [...two.querySelectorAll("[data-board-piece] > circle")].map(stoneStyle);
  expect(
    twoStones.filter((stone) => stone.edge === look.winning && stone.width === "0.095"),
  ).toHaveLength(5);
  expect(
    twoStones.filter((stone) => stone.edge === look.winning).map((stone) => stone.fill),
  ).toEqual(Array.from({ length: 5 }, () => look.fills[0]));
  expect(
    twoStones.filter((stone) => stone.edge === look.edges[1]).map((stone) => stone.fill),
  ).toEqual(Array.from({ length: 4 }, () => look.fills[1]));
  expect(
    completedFour.querySelectorAll(
      `[data-board-piece] > circle[stroke="${look.winning}"][stroke-width="0.095"]`,
    ),
  ).toHaveLength(5);
  expect(four.querySelectorAll(`[stroke="${look.winning}"]`)).toHaveLength(0);
  expect(two.querySelectorAll('[data-latest="true"] circle')).toHaveLength(2);
  expect(two.querySelectorAll("[data-last-move]")).toHaveLength(1);
  for (const [index, position] of ["D1", "D3", "D5", "D7"].entries()) {
    const mark = four.querySelector(`[data-last-move="${position}"]`)!;
    const latest = index === 3;
    const ink = index === 1 ? "#171717" : "#ffffff";
    expect(mark.getAttribute("data-latest")).toBe(String(latest));
    expect(mark.querySelectorAll("circle")).toHaveLength(latest ? 2 : 1);
    expect(mark.querySelector("circle")!.getAttribute("stroke")).toBe(ink);
    expect(mark.querySelector("circle")!.getAttribute("stroke-width")).toBe(
      latest ? "0.075" : "0.05",
    );
    if (latest) expect(mark.querySelector('circle[r="0.08"]')!.getAttribute("fill")).toBe(ink);
  }

  const buttons = [...four.querySelectorAll("button")];
  expect(new Set(buttons.map((button) => button.getAttribute("aria-label"))).size).toBe(225);
  expect(buttons[0].getAttribute("aria-label")).toBe("A15 空点");
  for (const label of ["A1 黒", "A3 白", "A5 赤", "A7 青"])
    expect(four.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!.disabled).toBe(true);
  for (const board of [two, completedFour]) {
    expect(board.querySelectorAll("button")).toHaveLength(225);
    expect(board.querySelectorAll("button:enabled")).toHaveLength(0);
  }
  act(() => buttons[0].click());
  expect(place.mock.calls).toEqual([[{ x: 0, y: 14 }]]);
});

test("五目並べの盤と石をラジオで選ぶと対応する ID を通知する", () => {
  const select = mock((_id: string) => {});
  function Settings() {
    const [selected, setSelected] = useState("celadon");
    return (
      <GomokuAppearanceChoices
        selected={selected}
        onSelect={(id) => {
          setSelected(id);
          select(id);
        }}
      />
    );
  }
  const view = render(<Settings />);
  const group = view.querySelector('[role="radiogroup"]')!;
  const labelId = group.getAttribute("aria-labelledby")!;
  expect(document.getElementById(labelId)?.textContent).toBe("五目並べの盤と石");
  const radios = [...group.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
  expect(
    radios.map((radio) => [radio.getAttribute("aria-label"), radio.value, radio.checked]),
  ).toEqual([
    ["標準", "classic", false],
    ["青磁", "celadon", true],
    ["夜藍", "indigo", false],
  ]);
  act(() => radios[2].click());
  expect(select.mock.calls).toEqual([["indigo"]]);
  expect(radios.map((radio) => radio.checked)).toEqual([false, false, true]);
});

test("ラジオへ不正な値が渡った場合は選択を通知しない", () => {
  const select = mock(() => {});
  const view = render(<GomokuAppearanceChoices selected="constructor" onSelect={select} />);
  const [classic, celadon] = view.querySelectorAll<HTMLInputElement>('input[type="radio"]');
  expect(classic.checked).toBe(true);
  celadon.value = "unknown-set";
  act(() => {
    classic.focus();
    classic.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
  });
  expect(document.activeElement).toBe(celadon);
  expect(select.mock.calls).toEqual([]);
  expect(classic.checked).toBe(true);
  expect(celadon.checked).toBe(false);
});

test.each([undefined, "unknown-set", "__proto__"])(
  "未指定または不正な値 %s には標準を表示する",
  (appearance) => {
    const view = render(
      <GomokuBoard
        game={twoPlayerGame}
        appearance={appearance}
        canPlay={false}
        onPlaceStone={() => {}}
      />,
    );
    expect(view.querySelector("rect")!.getAttribute("fill")).toBe("#e7c48c");
    expect(view.querySelectorAll('[stroke="#7c3aed"]')).toHaveLength(5);
    expect(
      stoneStyle(view.querySelector('[data-board-piece] > circle[stroke="#7c3aed"]')!).fill,
    ).toEqual(["#555", "#171717"]);
  },
);
