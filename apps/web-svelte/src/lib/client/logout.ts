import { defaultGameId, gameCatalog } from "@tetraboard/protocol/games";
import { signedOut } from "./session.svelte.ts";
import { returnKey } from "./account.ts";

export async function logout() {
  const response = await fetch("/api/auth/sign-out", {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    throw new Error(
      body && typeof body === "object" && "message" in body && typeof body.message === "string"
        ? body.message
        : "通信に失敗しました。もう一度お試しください。",
    );
  }
  try {
    for (const key of [
      returnKey,
      "tetraboard:supporter-checkout",
      "tetraboard:supporter-setup-return",
    ])
      sessionStorage.removeItem(key);
  } catch {
    /* Cookie は失効しています。 */
  }
  signedOut();
  location.replace(gameCatalog[defaultGameId].lobbyPath);
}
