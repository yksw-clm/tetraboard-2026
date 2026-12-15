import { browserSettings } from "./browserSettings.ts";
let context: AudioContext | undefined;
let buffer: AudioBuffer | undefined;
export function activateEntrySound() {
  if (!browserSettings.getSnapshot().soundEnabled || document.hidden || !window.AudioContext)
    return;
  try {
    if (!context) {
      const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
      if (session) session.type = "ambient";
      const audio = new window.AudioContext();
      context = audio;
      void fetch(new URL("../assets/join.mp3", import.meta.url))
        .then((response) => response.arrayBuffer())
        .then((bytes) => audio.decodeAudioData(bytes))
        .then((decoded) => {
          buffer = decoded;
        })
        .catch(() => {
          context = undefined;
        });
    }
    void context.resume().catch(() => {});
  } catch {
    // 音声を使えなくても入室できます。
  }
}
export function playEntrySound(allowHidden = false) {
  if (
    !context ||
    !buffer ||
    (!allowHidden && document.hidden) ||
    !browserSettings.getSnapshot().soundEnabled
  )
    return;
  try {
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    source.start();
  } catch {
    // 音声の失敗で遷移を止めません。
  }
}
