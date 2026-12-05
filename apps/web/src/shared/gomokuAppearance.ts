export const gomokuAppearanceIds = ["classic", "celadon", "indigo"] as const;
export type GomokuAppearanceId = (typeof gomokuAppearanceIds)[number];

export function isGomokuAppearanceId(value: unknown): value is GomokuAppearanceId {
  return gomokuAppearanceIds.some((id) => id === value);
}
