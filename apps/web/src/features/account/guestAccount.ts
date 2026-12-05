import {
  accountProfileSchema,
  profileInputSchema,
  type AccountProfile,
  type AvatarPresetId,
} from "@tetraboard/protocol";
import { legalVersion } from "@tetraboard/protocol/legal-consent";
import {
  accountRequest,
  readAccountSessionWithTimeout,
  type readAccountSession,
  type createRoomEntryScope,
} from "./accountApi";
import { getRoomEntryProfile } from "./roomEntryProfile";

type RoomEntrySession = Awaited<ReturnType<typeof readAccountSession>> & { user: AccountProfile };
let pending: Promise<RoomEntrySession> | null = null;
export async function ensureGuestAccount(
  name: string,
  user: AccountProfile | null,
  avatarPresetId?: AvatarPresetId,
): Promise<AccountProfile> {
  return getRoomEntryProfile(user) ?? (await ensureGuestSession(name, avatarPresetId)).user;
}

async function ensureGuestSession(
  name: string,
  avatarPresetId?: AvatarPresetId,
  assertCurrent?: () => void,
): Promise<RoomEntrySession> {
  const parsed = profileInputSchema.shape.name.safeParse(name);
  if (!parsed.success) throw new Error("ニックネームを1〜10文字で入力してください。");
  if (pending) return pending;
  const create = async () => {
    assertCurrent?.();
    const session = await readAccountSessionWithTimeout();
    assertCurrent?.();
    const current = getRoomEntryProfile(session.user);
    if (current) return { ...session, user: current };
    const result = accountProfileSchema.parse(
      await accountRequest("/api/account/guest", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Legal-Consent": legalVersion },
        body: JSON.stringify({ name: parsed.data, avatarPresetId }),
        signal: AbortSignal.timeout(10000),
      }),
    );
    assertCurrent?.();
    const confirmed = await readAccountSessionWithTimeout();
    if (!confirmed.user || confirmed.user.profileId !== result.profileId)
      throw new Error("ゲストの認証情報を保存できません。Cookieの設定を確認してください。");
    return { ...confirmed, user: confirmed.user };
  };
  // 別タブから同時に初参加しても、同じブラウザでは先に作成したゲストを使います。
  pending = (
    navigator.locks ? navigator.locks.request("tetraboard:guest-account", create) : create()
  ).finally(() => {
    pending = null;
  });
  return pending;
}

export const guestIdentityChangedMessage =
  "別の操作でプロフィールが設定されました。表示された名前とアイコンを確認して、もう一度進んでください。";

export async function prepareRoomGuest(
  name: string,
  user: AccountProfile | null,
  avatarPresetId: AvatarPresetId | undefined,
  scope: ReturnType<typeof createRoomEntryScope>,
): Promise<AccountProfile> {
  const profile =
    getRoomEntryProfile(user) ??
    (
      await scope.confirm((assertCurrent) =>
        ensureGuestSession(name, avatarPresetId, assertCurrent),
      )
    )?.user;
  if (
    !profile ||
    (avatarPresetId !== undefined &&
      (!profile.isGuest ||
        profile.name !== name.trim() ||
        profile.avatarPresetId !== avatarPresetId))
  )
    throw new Error(guestIdentityChangedMessage);
  return profile;
}
