export function practiceReplay<Match extends { id: string; state: { status: string } }, Frame>(
  current: () => Match | null,
  build: (match: Match, signal: AbortSignal) => Promise<Frame[]>,
) {
  let replay = $state.raw<{
    id: string;
    frames: Frame[];
    error: string | null;
  }>();
  let attempt = $state(0);
  function retry() {
    replay = undefined;
    attempt++;
  }
  $effect(() => {
    const finished = current();
    if (!finished || finished.state.status !== "finished") {
      replay = undefined;
      return;
    }
    void attempt;
    const controller = new AbortController();
    const { signal } = controller;
    void (async () => {
      try {
        const frames = await build(finished, signal);
        if (!signal.aborted) replay = { id: finished.id, frames, error: null };
      } catch {
        if (!signal.aborted)
          replay = {
            id: finished.id,
            frames: [],
            error: "棋譜を取得できませんでした。再度お試しください。",
          };
      }
    })();
    return () => controller.abort();
  });
  const loaded = $derived(replay?.id === current()?.id ? replay : undefined);
  const frames = $derived(loaded?.frames ?? []);
  return {
    get frames() {
      return frames;
    },
    get status() {
      return {
        loading: current()?.state.status === "finished" && !loaded,
        error: loaded?.error ?? null,
        retry,
      };
    },
  };
}
