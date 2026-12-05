import type { ReactNode } from "react";
import {
  gomokuStoneColors,
  type GomokuAppearance,
  type GomokuStoneColor,
} from "../gomokuAppearance";

export const gomokuBoardSize = 15;
export const gomokuBoardExtent = 15.75;
export const gomokuGridStart = 1.1;

const starPoints = [
  [3, 3],
  [11, 3],
  [7, 7],
  [3, 11],
  [11, 11],
];

export function GomokuBoardSvg({
  palette,
  idPrefix,
  className,
  viewBox = `0 0 ${gomokuBoardExtent} ${gomokuBoardExtent}`,
  coordinates,
  children,
}: {
  palette: GomokuAppearance;
  idPrefix: string;
  className: string;
  viewBox?: string;
  coordinates?: { columns: (number | string)[]; rows: (number | string)[] };
  children: ReactNode;
}) {
  return (
    <svg viewBox={viewBox} className={className} aria-hidden="true">
      <defs>
        {gomokuStoneColors.map((color) => {
          const { fill, highlight } = palette.stones[color];
          return (
            highlight && (
              <radialGradient key={color} id={`${idPrefix}-${color}`} cx="30%" cy="25%">
                <stop stopColor={highlight} />
                <stop offset="1" stopColor={fill} />
              </radialGradient>
            )
          );
        })}
      </defs>
      <rect width={gomokuBoardExtent} height={gomokuBoardExtent} fill={palette.face} />
      {Array.from({ length: gomokuBoardSize }, (_, i) => {
        const point = i + gomokuGridStart;
        const end = gomokuBoardSize - 1 + gomokuGridStart;
        return (
          <g key={i}>
            <path
              d={`M ${gomokuGridStart} ${point} H ${end} M ${point} ${gomokuGridStart} V ${end}`}
              stroke={palette.lines}
              strokeWidth="0.025"
            />
            {coordinates && (
              <>
                <text
                  x={point}
                  y="0.43"
                  textAnchor="middle"
                  fontSize="0.34"
                  fill={palette.coordinates}
                >
                  {coordinates.columns[i]}
                </text>
                <text
                  x="0.38"
                  y={point + 0.12}
                  textAnchor="middle"
                  fontSize="0.34"
                  fill={palette.coordinates}
                >
                  {coordinates.rows[i]}
                </text>
              </>
            )}
          </g>
        );
      })}
      {starPoints.map(([x, y]) => (
        <circle
          key={`${x},${y}`}
          cx={x + gomokuGridStart}
          cy={y + gomokuGridStart}
          r="0.08"
          fill={palette.lines}
        />
      ))}
      {children}
    </svg>
  );
}

export function GomokuStone({
  palette,
  idPrefix,
  color,
  cx,
  cy,
  winning = false,
}: {
  palette: GomokuAppearance;
  idPrefix: string;
  color: GomokuStoneColor;
  cx: number;
  cy: number;
  winning?: boolean;
}) {
  const { fill, highlight, edge } = palette.stones[color];
  return (
    <circle
      cx={cx}
      cy={cy}
      r="0.43"
      fill={highlight ? `url(#${idPrefix}-${color})` : fill}
      stroke={winning ? palette.winning : edge}
      strokeWidth={winning ? 0.095 : palette.stoneStrokeWidth}
    />
  );
}
