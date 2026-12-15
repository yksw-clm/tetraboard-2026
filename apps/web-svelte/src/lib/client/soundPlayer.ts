export type SoundEffect = "put" | "start" | "end";

interface SoundPlayerOptions {
  sources: Record<SoundEffect, string>;
  available: () => boolean;
  visible: () => boolean;
  configureSession: () => void;
  createContext: () => AudioContext;
  fetch: (url: string) => Promise<Response>;
}

/** 音声の失敗を操作・通信へ伝播させず、操作前の音は後から再演しません。 */
export class SoundPlayer {
  private readonly options: SoundPlayerOptions;
  private context: AudioContext | null = null;
  private readonly files = new Map<SoundEffect, Promise<ArrayBuffer>>();
  private readonly decoding = new Map<SoundEffect, Promise<void>>();
  private readonly buffers = new Map<SoundEffect, AudioBuffer>();
  private readonly playing = new Set<AudioBufferSourceNode>();
  private enabled = true;
  private putEndsAt = 0;
  constructor(options: SoundPlayerOptions) {
    this.options = options;
  }
  setEnabled(enabled: boolean) {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    if (!enabled) this.stop();
    else this.activate();
  }
  prepare(): void {
    if (!this.options.available()) return;
    for (const sound of Object.keys(this.options.sources) as SoundEffect[]) {
      if (!this.files.has(sound)) {
        const file = Promise.resolve()
          .then(() => this.options.fetch(this.options.sources[sound]))
          .then((response) => {
            if (!response.ok) throw new Error("Sound request failed");
            return response.arrayBuffer();
          });
        this.files.set(sound, file);
        void file.catch(() => this.files.delete(sound));
      }
      const context = this.context;
      if (context === null || this.buffers.has(sound) || this.decoding.has(sound)) continue;
      const decoding = this.files
        .get(sound)!
        .then((file) => context.decodeAudioData(file.slice(0)))
        .then((buffer) => {
          this.buffers.set(sound, buffer);
        })
        .catch(() => {})
        .finally(() => this.decoding.delete(sound));
      this.decoding.set(sound, decoding);
    }
  }

  activate(): void {
    if (!this.enabled || !this.options.available() || !this.options.visible()) return;
    try {
      // 排他的なセッションで一度再生してから変更することを避けます。
      this.options.configureSession();
      if (this.context === null) {
        this.context = this.options.createContext();
      }
      if (this.context.state !== "running") void this.context.resume().catch(() => {});
      this.prepare();
    } catch {
      // API未対応やOSの中断中も、ゲームの操作を継続します。
    }
  }

  play(sounds: readonly SoundEffect[]): void {
    const context = this.context;
    if (!this.enabled || context?.state !== "running" || !this.options.visible()) return;
    let at = context.currentTime;
    for (const sound of sounds) {
      const buffer = this.buffers.get(sound);
      if (buffer === undefined) continue;
      if (sound === "end") at = Math.max(at, this.putEndsAt);
      let source: AudioBufferSourceNode | null = null;
      try {
        source = context.createBufferSource();
        source.buffer = buffer;
        source.connect(context.destination);
        const playing = source;
        source.onended = () => {
          this.playing.delete(playing);
          playing.disconnect();
        };
        this.playing.add(source);
        source.start(at);
        at += buffer.duration;
        if (sound === "put") this.putEndsAt = at;
      } catch {
        if (source !== null) {
          this.playing.delete(source);
          source.disconnect();
        }
      }
    }
  }

  stop(): void {
    for (const source of this.playing) {
      source.onended = null;
      try {
        source.stop();
        source.disconnect();
      } catch {
        // 終了済みの音声も破棄します。
      }
    }
    this.playing.clear();
    this.putEndsAt = 0;
  }
}
