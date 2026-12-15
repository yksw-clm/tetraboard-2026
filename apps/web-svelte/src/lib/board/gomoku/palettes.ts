export const gomokuAppearanceIds = ["classic", "celadon", "indigo"] as const;
export type GomokuAppearanceId = (typeof gomokuAppearanceIds)[number];

export const gomokuStoneColors = ["black", "white", "red", "blue"] as const;
export type GomokuStoneColor = (typeof gomokuStoneColors)[number];

export type GomokuAppearance = {
  label: string;
  face: string;
  lines: string;
  coordinates: string;
  stones: Record<GomokuStoneColor, { fill: string; highlight?: string; edge: string }>;
  stoneStrokeWidth: number;
  winning: string;
};

export const gomokuPalettes: Record<GomokuAppearanceId, GomokuAppearance> = {
  classic: {
    label: "標準",
    face: "#e7c48c",
    lines: "#72502e",
    coordinates: "#4a321d",
    stones: {
      black: { fill: "#171717", highlight: "#555", edge: "#171717" },
      white: { fill: "#e5e5e5", highlight: "#fff", edge: "#a89880" },
      red: { fill: "#b91c1c", highlight: "#ff7777", edge: "#171717" },
      blue: { fill: "#1d4ed8", highlight: "#72b3ff", edge: "#171717" },
    },
    stoneStrokeWidth: 0.025,
    winning: "#7c3aed",
  },
  celadon: {
    label: "青磁",
    face: "#c7ded1",
    lines: "#466354",
    coordinates: "#253d35",
    stones: {
      black: { fill: "#263238", edge: "#182925" },
      white: { fill: "#fffaf1", edge: "#4a5f54" },
      red: { fill: "#a12e30", edge: "#651d22" },
      blue: { fill: "#244e88", edge: "#163859" },
    },
    stoneStrokeWidth: 0.025,
    winning: "#5922a3",
  },
  indigo: {
    label: "夜藍",
    face: "#20364c",
    lines: "#8ba6b4",
    coordinates: "#d4e0e4",
    stones: {
      black: { fill: "#131b26", highlight: "#445262", edge: "#c2d1d8" },
      white: { fill: "#e2eaf0", highlight: "#ffffff", edge: "#f7fafb" },
      red: { fill: "#891f2e", highlight: "#ca5656", edge: "#ffc1b9" },
      blue: { fill: "#214677", highlight: "#457cba", edge: "#bcdeff" },
    },
    stoneStrokeWidth: 0.05,
    winning: "#ffdb77",
  },
};

export function getGomokuPalette(id: string | undefined): GomokuAppearance | undefined {
  if (id !== undefined && Object.hasOwn(gomokuPalettes, id)) {
    return gomokuPalettes[id as GomokuAppearanceId];
  }
}
