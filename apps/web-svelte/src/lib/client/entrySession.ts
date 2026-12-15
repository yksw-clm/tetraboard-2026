import {
  accountProfileSchema,
  accountSessionSchema,
  profileInputSchema,
  type AccountProfile,
  type AvatarPresetId,
} from "@tetraboard/protocol";
import { legalVersion } from "@tetraboard/protocol/legal-consent";
import { parseSession, sessionTimeoutMs, type SessionState, type SessionUser } from "./session.ts";
import { acceptEntrySession, latestSessionCheck, session } from "./session.svelte.ts";

export const entryHeaders = { "Content-Type": "application/json", "X-Legal-Consent": legalVersion };
export function entryProfile<T extends Pick<SessionUser, "isGuest" | "nameCustomized">>(
  user: T | null,
) {
  return user && (!user.isGuest || user.nameCustomized) ? user : null;
}

async function request(path: string, init?: RequestInit) {
  const response = await fetch(path, {
    ...init,
    credentials: "same-origin",
    cache: "no-store",
    signal: AbortSignal.timeout(sessionTimeoutMs),
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      body && typeof body === "object" && "message" in body && typeof body.message === "string"
        ? body.message
        : "通信に失敗しました。もう一度お試しください。";
    throw new Error(message);
  }
  return {
    body,
    status: response.status,
    viewer: response.headers.get("X-Supporter-Viewer-Ref"),
    entryRef: response.headers.get("X-Room-Entry-Session-Ref"),
  };
}

async function readSession() {
  const { body, viewer, entryRef } = await request("/api/account/session");
  const { user } = accountSessionSchema.parse(body);
  return {
    user,
    state: parseSession({ user }, user?.isGuest ? null : viewer, entryRef),
    created: false,
  };
}

export function matchesRoomEntrySession(previous: SessionState, next: SessionState) {
  if (previous.status !== "signed-in" || next.status !== "signed-in")
    return previous.status === "signed-out" && next.status === "signed-out";
  const a = previous.user;
  const b = next.user;
  const previousRef = a.isGuest ? a.entryRef : a.viewerRef;
  const nextRef = b.isGuest ? b.entryRef : b.viewerRef;
  return (
    Boolean(a.profileId) &&
    a.profileId === b.profileId &&
    a.username === b.username &&
    Boolean(a.isGuest) === Boolean(b.isGuest) &&
    Boolean(previousRef) &&
    previousRef === nextRef
  );
}

let pending: ReturnType<typeof readSession> | undefined;

// 大会ではエントリーが成功してから画面の本人を切り替えます。
export async function tournamentGuest(name: string, waitCurrent: () => Promise<void>) {
  return (await ensureGuest(name, undefined, waitCurrent)).state;
}

function ensureGuest(
  name: string,
  avatarPresetId: AvatarPresetId | undefined,
  waitCurrent: () => Promise<void>,
  checkIdentity?: (state: SessionState) => void,
) {
  const parsed = profileInputSchema.shape.name.safeParse(name);
  if (!parsed.success) throw new Error("ニックネームを1〜10文字で入力してください。");
  if (pending) return pending;
  async function create() {
    await waitCurrent();
    const current = await readSession();
    await waitCurrent();
    checkIdentity?.(current.state);
    if (entryProfile(current.user)) return current;
    const { body, status } = await request("/api/account/guest", {
      method: "POST",
      headers: entryHeaders,
      body: JSON.stringify({ name: parsed.data, avatarPresetId }),
    });
    const guest = accountProfileSchema.parse(body);
    await waitCurrent();
    const confirmed = await readSession();
    if (!confirmed.user || confirmed.user.profileId !== guest.profileId)
      throw new Error("ゲストの認証情報を保存できません。Cookieの設定を確認してください。");
    // 既存のアカウントが返った場合（200）は、本人の切り替えを許可しません。
    const created =
      status === 201 &&
      !!guest.profileId &&
      guest.isGuest === true &&
      confirmed.user.isGuest === true &&
      confirmed.user.username === guest.username;
    return { ...confirmed, created };
  }
  pending = (
    navigator.locks ? navigator.locks.request("tetraboard:guest-account", create) : create()
  ).finally(() => {
    pending = undefined;
  });
  return pending;
}

export class SessionCheckError extends Error {}

export function entrySession(active: () => boolean) {
  let original = session.current;
  let stale = false;
  let checked = latestSessionCheck();
  if (checked?.pending) checked = undefined;
  function isCurrent() {
    return !stale && active() && matchesRoomEntrySession(original, session.current);
  }
  function assertCurrent() {
    if (!isCurrent()) throw new Error("Stale entry");
  }
  async function waitCurrent() {
    // 復帰時の確認が終わるまで、古い本人の席を保存したり次の要求を送ったりしません。
    while (active()) {
      const check = latestSessionCheck();
      if (!check || check === checked) break;
      const success = await check.promise;
      if (check !== latestSessionCheck()) continue;
      checked = check;
      if (!success) throw new SessionCheckError();
    }
    assertCurrent();
  }
  async function confirm(guest?: { name: string; avatarPresetId?: AvatarPresetId }) {
    await waitCurrent();
    const before = checked;
    function checkIdentity(next: SessionState, created = false) {
      assertCurrent();
      if (matchesRoomEntrySession(original, next)) return;
      if (checked === before) {
        if (created && original.status === "signed-out") return;
        acceptEntrySession(next);
      }
      stale = true;
      throw new Error("Stale entry");
    }

    const { user, state, created } = guest
      ? await ensureGuest(guest.name, guest.avatarPresetId, waitCurrent, checkIdentity)
      : await readSession();
    await waitCurrent();
    checkIdentity(state, created);
    // 復帰時に確認した本人とプロフィールを、先に始めた照会の応答で戻しません。
    if (checked !== before) {
      if (!user || session.current.status !== "signed-in") return null;
      const { name, avatarUrl, nameCustomized, profileCompleted } = session.current.user;
      return { ...user, name, avatarUrl, nameCustomized, profileCompleted };
    }
    acceptEntrySession(state);
    original = session.current;
    return user;
  }
  async function prepareGuest(
    user: AccountProfile | null,
    name: string,
    avatarPresetId?: AvatarPresetId,
  ) {
    const profile = entryProfile(user) ?? (await confirm({ name, avatarPresetId }));
    if (
      !profile ||
      (avatarPresetId !== undefined &&
        (!profile.isGuest ||
          profile.name !== name.trim() ||
          profile.avatarPresetId !== avatarPresetId))
    )
      throw new Error(
        "別の操作でプロフィールが設定されました。表示された名前とアイコンを確認して、もう一度進んでください。",
      );
    return profile;
  }
  return {
    waitCurrent,
    confirm,
    prepareGuest,
    isCurrent,
  };
}
