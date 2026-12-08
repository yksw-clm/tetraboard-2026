import { checkAccountPrivacy } from "./accountPrivacy";
import { accountProfileSchema, accountSessionSchema } from "@tetraboard/protocol";
import { readGuestRegistration } from "./guestRegistration";
import {
  accountRequestGeneration,
  isCurrentAccountRequest,
  StaleAccountRequestError,
} from "./accountRequestScope";
import type { useAccount } from "./useAccount";

export const accountCommunicationError = "通信に失敗しました。もう一度お試しください。";

async function readAccountResponse(
  path: string,
  init?: RequestInit,
  options?: { requireJson?: boolean },
) {
  const response = await fetch(path, { ...init, credentials: "same-origin", cache: "no-store" });
  const body = (await response.json().catch((error: unknown) => {
    if (response.ok && options?.requireJson) throw error;
    return null;
  })) as { message?: string } | null;
  if (response.status === 401) checkAccountPrivacy();
  if (!response.ok) throw new Error(body?.message ?? accountCommunicationError);
  return { body, headers: response.headers };
}
export async function accountRequest(
  path: string,
  init?: RequestInit,
  options?: { requireJson?: boolean },
): Promise<unknown> {
  return (await readAccountResponse(path, init, options)).body;
}
export async function readAccount(signal?: AbortSignal) {
  return accountSessionSchema.parse(await accountRequest("/api/account/session", { signal })).user;
}
export async function readAccountSession(signal?: AbortSignal) {
  const { body, headers } = await readAccountResponse("/api/account/session", { signal });
  const { user } = accountSessionSchema.parse(body);
  const viewerRef =
    user && !user.isGuest ? headers.get("X-Supporter-Viewer-Ref") || undefined : undefined;
  return {
    user,
    viewerRef,
    roomEntryRef: user?.isGuest ? headers.get("X-Room-Entry-Session-Ref") || undefined : viewerRef,
  };
}
export type ReadRoomEntrySession = (
  assertCurrent: () => void,
) => ReturnType<typeof readAccountSession>;
export type RoomEntryAccountScope = {
  isCurrent: () => boolean;
  pendingFocus?: () => Promise<unknown> | undefined;
};

export const accountSessionTimeoutMs = 10_000;

export async function readAccountSessionWithTimeout(controller = new AbortController()) {
  const { signal } = controller;
  signal.throwIfAborted();
  let abort: (() => void) | undefined;
  const stopped = new Promise<never>((_, reject) => {
    abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
  });
  const timer = setTimeout(() => controller.abort(), accountSessionTimeoutMs);
  try {
    return await Promise.race([readAccountSession(signal), stopped]);
  } finally {
    clearTimeout(timer);
    if (abort) signal.removeEventListener("abort", abort);
  }
}
function roomEntryGenerationScope(): RoomEntryAccountScope {
  const generation = accountRequestGeneration();
  return { isCurrent: () => isCurrentAccountRequest(generation) };
}

export function createRoomEntryScope(
  account: ReturnType<typeof useAccount>,
  isEntryActive: () => boolean,
) {
  const accountScope = account.roomEntryScope ?? roomEntryGenerationScope;
  let identity = accountScope();
  const isCurrent = (target: "entry" | "account" = "entry") =>
    (target === "account" || isEntryActive()) && identity.isCurrent();
  const assertCurrent = (target: "entry" | "account" = "entry") => {
    if (!isCurrent(target)) throw new StaleAccountRequestError();
  };
  async function waitForFocus(target: "entry" | "account" = "entry") {
    while (target === "account" || isEntryActive()) {
      const pending = identity.pendingFocus?.();
      if (!pending) break;
      await pending;
    }
  }
  async function waitCurrent(target: "entry" | "account" = "entry") {
    await waitForFocus(target);
    assertCurrent(target);
  }
  return {
    isCurrent,
    assertCurrent,
    waitForFocus,
    waitCurrent,
    async confirm(readSession?: ReadRoomEntrySession) {
      if (identity.pendingFocus?.()) await waitForFocus();
      if (!isCurrent()) return null;
      if (account.confirmRoomEntry) {
        try {
          const session = await account.confirmRoomEntry(isEntryActive, readSession);
          if (!session || !isEntryActive()) return null;
          identity = session;
          await waitForFocus();
          return isCurrent() ? session : null;
        } catch (error) {
          identity = accountScope();
          throw error;
        }
      }
      const user = readSession ? (await readSession(assertCurrent)).user : await readAccount();
      if (!isCurrent()) return null;
      account.update(user);
      identity = accountScope();
      return { user };
    },
  };
}
export async function saveGuestName(name: string, avatarPresetId?: string) {
  return accountProfileSchema.parse(
    await accountRequest("/api/account/guest/name", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, ...(avatarPresetId ? { avatarPresetId } : {}) }),
    }),
  );
}
export async function saveProfile(setup: boolean, data: FormData) {
  const registration = setup ? readGuestRegistration() : null;
  return accountProfileSchema.parse(
    await accountRequest(setup ? "/api/account/setup" : "/api/account/profile", {
      method: setup ? "POST" : "PATCH",
      ...(registration
        ? {
            headers: {
              "X-Registration-Id": registration.registrationId,
              "X-Registration-Secret": registration.secret,
            },
          }
        : {}),
      body: data,
    }),
  );
}
export async function convertAvatar(file: File): Promise<Blob> {
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    file.size > 5 * 1024 * 1024 ||
    file.size === 0
  )
    throw new Error("5MB以下のJPEG・PNG・WebP画像を選んでください。");
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("このブラウザでは画像を変換できません。");
    const size = Math.min(bitmap.width, bitmap.height);
    context.drawImage(
      bitmap,
      (bitmap.width - size) / 2,
      (bitmap.height - size) / 2,
      size,
      size,
      0,
      0,
      256,
      256,
    );
    const native = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/webp", 0.85),
    );
    const blob =
      native?.type === "image/webp"
        ? native
        : await (await import("./webpEncoder")).encodeWebp(context.getImageData(0, 0, 256, 256));
    if (blob.size === 0 || blob.size > 1024 * 1024)
      throw new Error("画像の変換に失敗しました。別の画像をお試しください。");
    return blob;
  } finally {
    bitmap.close();
  }
}
