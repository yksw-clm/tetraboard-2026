const storageKey = "tetraboard:supporter-checkout";
const lifetimeMs = 70 * 60 * 1000;

export function saveSupporterCheckoutReturn(profileId: string) {
  try {
    sessionStorage.setItem(storageKey, JSON.stringify({ profileId, startedAt: Date.now() }));
  } catch {
    // 復帰の記録を保存できない場合も、決済画面へ進みます。
  }
}

export function clearSupporterCheckoutReturn() {
  try {
    sessionStorage.removeItem(storageKey);
  } catch {
    // 保存領域を利用できない場合は記録なしとして扱います。
  }
}

export function consumeSupporterCheckoutReturn(): string | null {
  try {
    const saved = sessionStorage.getItem(storageKey);
    if (saved === null) return null;
    sessionStorage.removeItem(storageKey);
    const value: unknown = JSON.parse(saved);
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const { profileId, startedAt } = value as Record<string, unknown>;
    const age = typeof startedAt === "number" ? Date.now() - startedAt : NaN;
    return Object.keys(value).length === 2 &&
      typeof profileId === "string" &&
      profileId.length > 0 &&
      age >= 0 &&
      age < lifetimeMs
      ? profileId
      : null;
  } catch {
    return null;
  }
}
