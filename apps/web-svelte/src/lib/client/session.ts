import type { AccountProfile } from "@tetraboard/protocol";

/** ヘッダーなど殻に要る項目だけ。ページで本人の詳細が要るときは、そのページで読み直す。 */
export type SessionUser = Pick<
  AccountProfile,
  "name" | "isGuest" | "profileCompleted" | "nameCustomized"
> & {
  profileId?: string;
  username?: string;
  viewerRef?: string;
  entryRef?: string;
  avatarUrl: string | null;
};
export type SessionState =
  | { status: "loading" }
  | { status: "signed-out" }
  | { status: "signed-in"; user: SessionUser }
  | { status: "error" };

export const sessionTimeoutMs = 10_000;

/**
 * `GET /api/account/session` の本文から殻に要る項目を取り出します。
 * 初回の JS を小さく保つため zod を使わず、使う項目の型だけを確かめます（設計文書の「zod の扱い」）。
 */
export function parseSession(
  body: unknown,
  viewerRef?: string | null,
  entryRef?: string | null,
): SessionState {
  if (typeof body !== "object" || body === null || !("user" in body)) return { status: "error" };
  const { user } = body as { user: unknown };
  if (user === null) return { status: "signed-out" };
  if (typeof user !== "object") return { status: "error" };
  const { profileId, username, name, nameCustomized, isGuest, profileCompleted, avatarUrl } =
    user as Record<string, unknown>;
  if (
    typeof name !== "string" ||
    (avatarUrl !== undefined && avatarUrl !== null && typeof avatarUrl !== "string") ||
    typeof profileCompleted !== "boolean" ||
    (isGuest !== undefined && typeof isGuest !== "boolean")
  )
    return { status: "error" };
  return {
    status: "signed-in",
    user: {
      ...(typeof profileId === "string" ? { profileId } : {}),
      ...(typeof username === "string" ? { username } : {}),
      ...(typeof viewerRef === "string" ? { viewerRef } : {}),
      ...(isGuest && entryRef ? { entryRef } : {}),
      ...(typeof nameCustomized === "boolean" ? { nameCustomized } : {}),
      name,
      profileCompleted,
      isGuest,
      avatarUrl: avatarUrl ?? null,
    },
  };
}
