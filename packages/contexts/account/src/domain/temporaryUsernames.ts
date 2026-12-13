// 初回のプロフィール作成で ID を省いた人に付ける仮の ID です。あとからプロフィールの編集で変えられます。
export const temporaryUsernameAttempts = 5;

export function createTemporaryUsername(randomBelow: (max: number) => number): string {
  return `tetra_${String(randomBelow(1_000_000)).padStart(6, "0")}`;
}

export type SetupUsernamePolicy = {
  // ゲストから連携した人の guest_ の ID を仮の ID に付け替えるか。
  replaceGuestUsername: boolean;
  isValidUsername: (username: string) => boolean;
};

// ID を省いたときに今の ID をそのまま使うなら、その ID を返します。null なら仮の ID を作ります。
export function keptSetupUsername(current: string | null, policy: SetupUsernamePolicy) {
  if (!current || !policy.isValidUsername(current)) return null;
  if (policy.replaceGuestUsername && current.startsWith("guest_")) return null;
  return current;
}
