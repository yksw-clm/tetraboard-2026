import type { Room } from "@tetraboard/protocol";
import { reportClientError } from "../../shared/clientErrors";

type Sample = {
  game: Room["settings"]["game"];
  status: Room["status"];
  ownTurn: boolean;
  lastMessageMs: number | null;
};

type Script = {
  duration: number;
  sourceURL: string;
  sourceFunctionName: string;
  invokerType: string;
};

type Frame = Pick<PerformanceEntry, "startTime" | "duration"> & {
  scripts?: readonly Script[];
};

export function isRoomStall(start: number, end: number, interrupted: boolean) {
  return !interrupted && end - start >= 5000;
}

export function summarizeFrames(frames: readonly Frame[], start: number, end: number) {
  let count = 0;
  let total = 0;
  let longest: Frame | undefined;
  for (const frame of frames) {
    if (frame.startTime >= end || frame.startTime + frame.duration <= start) continue;
    count++;
    total += frame.duration;
    if (!longest || frame.duration > longest.duration) longest = frame;
  }
  let top: Script | undefined;
  for (const script of longest?.scripts ?? []) {
    if (!top || script.duration > top.duration) top = script;
  }
  return { count, total, top };
}

function fileName(source: string) {
  try {
    const url = new URL(source, "https://example.invalid/");
    if (url.protocol === "http:" || url.protocol === "https:")
      return url.pathname.split("/").pop() || "-";
  } catch {
    // URL を読めない場合も元の文字列は送らない。
  }
  return "-";
}

export function roomStallMessage(
  sample: Sample,
  gap: number,
  { count, total, top }: ReturnType<typeof summarizeFrames>,
) {
  const last = sample.lastMessageMs === null ? "?" : `${Math.round(sample.lastMessageMs / 1000)}s`;
  const parts = [
    `game=${sample.game}`,
    `gap=${Math.round(gap / 1000)}s`,
    `status=${sample.status}`,
    `ownTurn=${Number(sample.ownTurn)}`,
    `lastMsg=${last}`,
    count ? `frames=${count}/${Math.round(total)}ms` : "frames=0",
  ];
  if (top) {
    parts.push(
      `top=${fileName(top.sourceURL)}:${top.sourceFunctionName || "-"}:${top.invokerType || "-"}:${Math.round(top.duration)}ms`,
    );
  }
  return parts
    .join(" ")
    .replace(/[\r\n\u2028\u2029]/g, " ")
    .slice(0, 200);
}

// ルーム間の移動やソケットの effect の再実行でも上限を共有する。
let reports = 0;
const limit = 3;

export function startRoomStallMonitor(read: (now: number) => Sample) {
  let observer: PerformanceObserver | undefined;
  let frames: Frame[] = [];
  const pending = new Set<number>();
  let timer: number | undefined;
  let interrupted = false;
  const interrupt = () => {
    interrupted = true;
  };
  const visibilityChanged = () => {
    if (document.visibilityState === "hidden") interrupt();
  };

  function stop() {
    window.clearInterval(timer);
    for (const id of pending) window.clearTimeout(id);
    pending.clear();
    document.removeEventListener("visibilitychange", visibilityChanged);
    document.removeEventListener("freeze", interrupt);
    window.removeEventListener("pagehide", interrupt);
    try {
      observer?.disconnect();
    } catch {
      // 監視の解除に失敗してもルームの後片付けを続ける。
    }
  }

  function prune(now: number) {
    frames = frames.filter((frame) => frame.startTime + frame.duration > now - 120_000);
  }

  function observe() {
    try {
      const type = ["long-animation-frame", "longtask"].find((entry) =>
        PerformanceObserver.supportedEntryTypes.includes(entry),
      );
      if (!type) return;
      observer = new PerformanceObserver((list) => {
        try {
          frames.push(...list.getEntries());
          prune(performance.now());
        } catch {
          // 描画情報を取得できなくても停止の検知を続ける。
        }
      });
      observer.observe({ type, buffered: true });
    } catch {
      // PerformanceObserver を使えない環境ではタイマーだけで計測する。
    }
  }

  function schedule(start: number, end: number, sample: Sample) {
    const id = window.setTimeout(() => {
      pending.delete(id);
      if (reports >= limit) return;
      try {
        const message = roomStallMessage(sample, end - start, summarizeFrames(frames, start, end));
        reports++;
        reportClientError("RoomStall", message);
      } catch {
        // 計測の失敗を新たな未処理エラーにしない。
      }
    }, 1000);
    pending.add(id);
  }

  if (reports >= limit) return () => {};
  try {
    let start = performance.now();
    let sample = read(start);
    visibilityChanged();
    document.addEventListener("visibilitychange", visibilityChanged);
    document.addEventListener("freeze", interrupt);
    window.addEventListener("pagehide", interrupt);
    observe();
    timer = window.setInterval(() => {
      try {
        if (reports >= limit) return stop();
        const now = performance.now();
        const hidden = document.visibilityState === "hidden";
        prune(now);
        if (isRoomStall(start, now, interrupted || hidden)) schedule(start, now, sample);
        start = now;
        sample = read(now);
        interrupted = hidden;
      } catch {
        stop();
      }
    }, 1000);
  } catch {
    stop();
  }
  return stop;
}
