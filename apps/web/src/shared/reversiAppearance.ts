export const reversiAppearanceLabels = {
  classic: "標準",
  walnut: "ウォールナット",
  slate: "スレート",
};

let styles: Promise<boolean> | undefined;

export function loadReversiAppearanceStyles(): Promise<boolean> {
  return (styles ??= readStyles());
}

async function readStyles(): Promise<boolean> {
  try {
    await import("./reversiAppearance.css");
    return true;
  } catch {
    return false;
  }
}
