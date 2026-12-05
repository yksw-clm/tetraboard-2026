export const shogiAppearanceIds = ["classic", "futamoji", "dark"] as const;
export type ShogiAppearanceId = (typeof shogiAppearanceIds)[number];

export function isShogiAppearanceId(value: unknown): value is ShogiAppearanceId {
  return typeof value === "string" && shogiAppearanceIds.some((id) => id === value);
}

const classic = {
  label: "標準",
  face: "#cb8900",
  lines: "#3b260c",
  coordinates: "#3b260c",
  lastFrom: { fill: "#54361870", border: null as string | null },
  lastTo: "#ffad32",
  selection: { fill: "#ffeb8980", border: "#9c6f14" },
  check: { fill: "#e93f3540", border: "#b84625" },
  legal: { fill: "#267541b0", border: "#f6ffd8c7" },
  forbidden: { fill: "#e93f35b0", border: "#fff0edc7" },
  handSelection: { fill: "#ffe3919c", border: "#bd7d10" },
  hover: "#fff0b735",
  handHover: "#fff6d16b",
  pending: "#9c6f14",
  eliminatedOpacity: 0.55,
  standardScale: 0.86,
  fourPlayerScale: 0.82,
  handScale: 1,
  handExtraWidth: 0,
};

export const shogiAppearances: Record<ShogiAppearanceId, typeof classic> = {
  classic,
  futamoji: {
    ...classic,
    label: "二文字",
    face: "#d69b00",
    lines: "#000000",
    coordinates: "#261900",
    lastFrom: { fill: "#5825721a", border: "#582572" },
    lastTo: "#582572",
    selection: { fill: "#fff0a8a6", border: "#684300" },
    check: { fill: "#e93f3555", border: "#8f2315" },
    legal: { fill: "#195333", border: "#f6ffd8" },
    forbidden: { fill: "#a7281b", border: "#fff0ed" },
    handSelection: { fill: "#fff0a8a6", border: "#684300" },
    pending: "#684300",
    standardScale: 0.93,
    fourPlayerScale: 0.92,
    handScale: 1.08,
    handExtraWidth: 1.8,
  },
  dark: {
    ...classic,
    label: "ダーク",
    face: "#333333",
    lines: "#ffffff",
    coordinates: "#ffffff",
    lastFrom: { fill: "#ffdfa466", border: "#ffdfa4" },
    lastTo: "#ffd36d",
    selection: { fill: "#fff3a64d", border: "#ffe085" },
    check: { fill: "#ff68595c", border: "#ff9b90" },
    legal: { fill: "#9dedb0", border: "#e9fff0" },
    forbidden: { fill: "#ff9388", border: "#fff0ed" },
    hover: "#fff3a645",
    pending: "#ffe085",
    eliminatedOpacity: 0.68,
  },
};
