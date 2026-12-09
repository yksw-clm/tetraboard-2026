import { xLoginEnabled } from "./socialProviders";

export function guestStorageNotice() {
  return `ゲストの名前と記録はこのブラウザで使えます。Cookieを削除すると復旧できません。Google${xLoginEnabled() ? "・X" : ""}・Discordに連携すると別端末でも使えます。`;
}
