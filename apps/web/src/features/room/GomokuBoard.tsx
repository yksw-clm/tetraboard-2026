import type { FourGomokuState } from "@tetraboard/four-gomoku";
import { boardPositionForDisplay } from "./boardRotation";
import { useId } from "react";
import type { GomokuState, Position } from "@tetraboard/gomoku";
import type { QuarterTurn } from "./boardRotation";
import { useBoardMotion } from "./useBoardMotion";
import type { BoardMotionContext } from "./boardMotion";
import { getGomokuPalette, gomokuPalettes } from "../../shared/gomokuPalettes";
import {
  GomokuBoardSvg,
  GomokuStone,
  gomokuBoardExtent as boardExtent,
  gomokuBoardSize as boardSize,
  gomokuGridStart as gridStart,
} from "../../shared/ui/GomokuBoardSvg";
import {
  useBoardAppearancePending,
  useBoardAppearanceSelection,
} from "../../shared/useBoardAppearanceSettings";
import { BoardAppearancePlaceholder } from "./BoardAppearancePlaceholder";

const columns = "ABCDEFGHIJKLMNO";

export function GomokuBoard({
  game,
  appearance,
  rotation = 0,
  canPlay,
  onPlaceStone,
  label = "五目並べの盤面",
  motion,
  fitBoardSize = false,
}: {
  motion?: BoardMotionContext | null;
  game: GomokuState | FourGomokuState;
  appearance?: string;
  rotation?: QuarterTurn;
  canPlay: boolean;
  onPlaceStone: (position: Position) => void;
  label?: string;
  legalMoves?: Position[];
  fitBoardSize?: boolean;
}) {
  const boardRef = useBoardMotion({
    context: motion,
    orientation: rotation,
    cells: game.board,
    destination: game.lastMove,
  });
  const selection = useBoardAppearanceSelection();
  const pending = useBoardAppearancePending();
  const palette = getGomokuPalette(appearance ?? selection) ?? gomokuPalettes.classic;
  const stoneGradientId = useId();
  const sizeClass = fitBoardSize ? "w-[var(--board-size)] place-self-center" : "w-full";
  if (pending && appearance === undefined) {
    return (
      <BoardAppearancePlaceholder className={`[grid-area:board] aspect-square ${sizeClass}`} />
    );
  }
  const display = (x: number, y: number) =>
    boardPositionForDisplay({ x, y }, boardSize, ((4 - rotation) % 4) as QuarterTurn);
  const original = (x: number, y: number) => boardPositionForDisplay({ x, y }, boardSize, rotation);
  const coordinates = {
    columns: Array.from({ length: boardSize }, (_, i) => {
      const { x, y } = original(i, 0);
      return rotation % 2 === 0 ? columns[x] : y + 1;
    }),
    rows: Array.from({ length: boardSize }, (_, i) => {
      const { x, y } = original(0, i);
      return rotation % 2 === 0 ? y + 1 : columns[x];
    }),
  };
  const winning = new Set(
    ("winningLines" in game ? game.winningLines : game.result?.winningLines)
      ?.flat()
      .map((p) => `${p.x},${p.y}`) ?? [],
  );
  return (
    <div
      ref={boardRef}
      role="group"
      aria-label={label}
      className={`relative aspect-square overflow-hidden rounded-md shadow-md [grid-area:board] ${sizeClass}`}
    >
      <GomokuBoardSvg
        palette={palette}
        idPrefix={stoneGradientId}
        className="absolute inset-0 size-full"
        coordinates={coordinates}
      >
        {game.board.flatMap((row, y) =>
          row.map((color, x) => {
            if (!color) return null;
            const latest = game.lastMove?.x === x && game.lastMove.y === y;
            const lastForColor = "lastMoves" in game ? game.lastMoves?.[color] : undefined;
            const marked = latest || (lastForColor?.x === x && lastForColor.y === y);
            const position = display(x, y);
            const cx = position.x + gridStart;
            const cy = position.y + gridStart;
            const ink = color === "white" ? "#171717" : "#ffffff";
            return (
              <g
                key={`${x},${y}`}
                data-board-piece={`${x},${y}`}
                className="origin-center [transform-box:fill-box]"
              >
                <GomokuStone
                  palette={palette}
                  idPrefix={stoneGradientId}
                  color={color}
                  cx={cx}
                  cy={cy}
                  winning={winning.has(`${x},${y}`)}
                />
                {marked && (
                  <g data-last-move={`${columns[x]}${y + 1}`} data-latest={latest}>
                    <circle
                      cx={cx}
                      cy={cy}
                      r="0.24"
                      fill="none"
                      stroke={ink}
                      strokeWidth={latest ? "0.075" : "0.05"}
                    />
                    {latest && <circle cx={cx} cy={cy} r="0.08" fill={ink} />}
                  </g>
                )}
              </g>
            );
          }),
        )}
      </GomokuBoardSvg>
      {Array.from({ length: boardSize }, (_, vy) =>
        Array.from({ length: boardSize }, (_, vx) => {
          const { x, y } = original(vx, vy);
          const cell = game.board[y][x];
          return (
            <button
              key={`${x},${y}`}
              type="button"
              aria-label={`${columns[x]}${y + 1}${cell ? ` ${{ black: "黒", white: "白", red: "赤", blue: "青" }[cell]}` : " 空点"}`}
              disabled={!canPlay || cell !== null}
              onClick={() => onPlaceStone({ x, y })}
              className="absolute m-0 cursor-pointer touch-manipulation border-0 bg-transparent p-0 enabled:hover:bg-violet-500/20 focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-default"
              style={{
                left: `${((vx + gridStart - 0.5) / boardExtent) * 100}%`,
                top: `${((vy + gridStart - 0.5) / boardExtent) * 100}%`,
                width: `${100 / boardExtent}%`,
                height: `${100 / boardExtent}%`,
              }}
            />
          );
        }),
      )}
    </div>
  );
}
