const checkoutKey = "tetraboard:supporter-checkout";
const setupKey = "tetraboard:supporter-setup-return";

type SetupReturn = { viewerRef: string; startedAt: number };
type CheckoutReturn = SetupReturn & { profileId: string };

function saveReturn(key: string, viewerRef: string | undefined, profileId?: string) {
  clearReturn(key);
  if (!validViewerRef(viewerRef)) return;
  try {
    sessionStorage.setItem(
      key,
      JSON.stringify({
        ...(profileId === undefined ? {} : { profileId }),
        viewerRef,
        startedAt: Date.now(),
      }),
    );
  } catch {
    // 保存領域を利用できない場合も、現在の手続きは続けます。
  }
}

function clearReturn(key: string) {
  try {
    sessionStorage.removeItem(key);
  } catch {
    // 保存領域を利用できない場合は記録なしとして扱います。
  }
}

function validViewerRef(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{22}$/.test(value);
}

function readReturn(key: string, consume: boolean): Record<string, unknown> | null {
  try {
    const saved = sessionStorage.getItem(key);
    if (saved === null) return null;
    if (consume) sessionStorage.removeItem(key);
    const value: unknown = JSON.parse(saved);
    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function parseReturn(
  value: Record<string, unknown> | null,
  minutes: number,
  keys: number,
): SetupReturn | null {
  if (!value || Object.keys(value).length !== keys) return null;
  const { viewerRef, startedAt } = value;
  if (!validViewerRef(viewerRef) || typeof startedAt !== "number") return null;
  const age = Date.now() - startedAt;
  return age >= 0 && age < minutes * 60_000 ? { viewerRef, startedAt } : null;
}

export function saveSupporterCheckoutReturn(profileId: string, viewerRef: string | undefined) {
  saveReturn(checkoutKey, viewerRef, profileId);
}

export function clearSupporterCheckoutReturn() {
  clearReturn(checkoutKey);
}

export function consumeSupporterCheckoutReturn(): CheckoutReturn | null {
  const value = readReturn(checkoutKey, true);
  const record = parseReturn(value, 70, 3);
  const profileId = value?.profileId;
  return record && typeof profileId === "string" && profileId.length > 0
    ? { ...record, profileId }
    : null;
}

export function saveSupporterSetupReturn(viewerRef: string | undefined) {
  saveReturn(setupKey, viewerRef);
}

export function clearSupporterSetupReturn() {
  clearReturn(setupKey);
}

export function hasSupporterSetupReturn() {
  try {
    return sessionStorage.getItem(setupKey) !== null;
  } catch {
    return false;
  }
}

export function consumeSupporterSetupReturn(): SetupReturn | null {
  return parseReturn(readReturn(setupKey, true), 60, 2);
}

export function readSupporterSetupReturn(): SetupReturn | null {
  return parseReturn(readReturn(setupKey, false), 60, 2);
}
