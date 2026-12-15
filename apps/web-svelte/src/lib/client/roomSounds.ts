import { onMount } from "svelte";
import { SoundPlayer } from "./soundPlayer.ts";
import { browserSettings } from "./browserSettings.ts";

export const roomSounds = new SoundPlayer({
  sources: {
    put: new URL("../assets/put.mp3", import.meta.url).href,
    start: new URL("../assets/start.mp3", import.meta.url).href,
    end: new URL("../assets/end.mp3", import.meta.url).href,
  },
  available: () => typeof window.AudioContext === "function",
  visible: () => document.visibilityState === "visible",
  configureSession: () => {
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session !== undefined) session.type = "ambient";
  },
  createContext: () => new window.AudioContext(),
  fetch: (url) => fetch(url),
});

/** captureで非同期の参加処理・着手処理より先に音声を有効化します。 */
export function useSoundEffects() {
  onMount(() => {
    const sync = () => roomSounds.setEnabled(browserSettings.getSnapshot().soundEnabled);
    sync();
    const unsubscribe = browserSettings.subscribe(sync);
    roomSounds.prepare();
    const activate = (event: Event) => {
      if (!event.isTrusted) return;
      roomSounds.activate();
    };
    const visibilityChanged = () => {
      if (document.visibilityState !== "visible") roomSounds.stop();
    };
    document.addEventListener("click", activate, true);
    document.addEventListener("pointerup", activate, true);
    document.addEventListener("keydown", activate, true);
    document.addEventListener("visibilitychange", visibilityChanged);
    return () => {
      unsubscribe();
      document.removeEventListener("click", activate, true);
      document.removeEventListener("pointerup", activate, true);
      document.removeEventListener("keydown", activate, true);
      document.removeEventListener("visibilitychange", visibilityChanged);
    };
  });
}
