export async function buildPracticeReplayFrames<Match, Event, Frame>(
  initial: Match,
  events: readonly Event[],
  apply: (match: Match, event: Event) => Match,
  frame: (match: Match, transition?: { before: Match; event: Event }) => Frame,
  signal: AbortSignal,
) {
  let match = initial;
  const frames = [frame(match)];
  let sliceStarted = performance.now();
  for (const event of events) {
    const before = match;
    match = apply(match, event);
    if (match === before) throw new Error("練習対局の棋譜を再生できませんでした。");
    frames.push(frame(match, { before, event }));
    if (performance.now() - sliceStarted >= 12) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      signal.throwIfAborted();
      sliceStarted = performance.now();
    }
  }
  return frames;
}
