import { accountProfileSchema, accountSessionSchema } from "@tetraboard/protocol";
import { readGuestRegistration } from "./guestRegistration.ts";
import { sessionTimeoutMs, type SessionUser } from "./session.ts";
import { loadSession } from "./session.svelte.ts";

export async function readSetupProfile(current: SessionUser, signal: AbortSignal) {
  const response = await fetch("/api/account/session", {
    credentials: "same-origin",
    cache: "no-store",
    signal: AbortSignal.any([signal, AbortSignal.timeout(sessionTimeoutMs)]),
  });
  if (!response.ok) throw new Error();
  const { user } = accountSessionSchema.parse(await response.json());
  signal.throwIfAborted();
  // 殻の確認後に本人が変わっていれば、以前の入力と別の人の情報を混ぜません。
  if (
    !user ||
    user.profileCompleted !== current.profileCompleted ||
    Boolean(user.isGuest) !== Boolean(current.isGuest) ||
    (current.entryRef && response.headers.get("X-Room-Entry-Session-Ref") !== current.entryRef) ||
    (user.profileId ?? undefined) !== current.profileId ||
    (user.username ?? undefined) !== current.username ||
    (response.headers.get("X-Supporter-Viewer-Ref") ?? undefined) !== current.viewerRef
  ) {
    await loadSession();
    return null;
  }
  return user;
}

export async function saveProfile(setup: boolean, data: FormData) {
  const registration = setup ? readGuestRegistration() : null;
  const response = await fetch(setup ? "/api/account/setup" : "/api/account/profile", {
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
    credentials: "same-origin",
    cache: "no-store",
  });
  return savedProfile(response);
}
export async function saveGuestName(name: string, avatarPresetId?: string) {
  return savedProfile(
    await fetch("/api/account/guest/name", {
      method: "PATCH",
      cache: "no-store",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, avatarPresetId }),
    }),
  );
}
async function savedProfile(response: Response) {
  const body = (await response.json().catch(() => null)) as { message?: string } | null;
  if (response.status === 401) void loadSession(fetch, true);
  if (!response.ok)
    throw new Error(body?.message ?? "通信に失敗しました。もう一度お試しください。");
  return accountProfileSchema.parse(body);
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
    // Canvas が WebP を出力できない環境でだけ、WASM エンコーダーを読み込みます。
    const blob =
      native?.type === "image/webp"
        ? native
        : await (
            await import("./images/webpEncoder.ts")
          ).encodeWebp(context.getImageData(0, 0, 256, 256));
    if (blob.size === 0 || blob.size > 1024 * 1024)
      throw new Error("画像の変換に失敗しました。別の画像をお試しください。");
    return blob;
  } finally {
    bitmap.close();
  }
}
