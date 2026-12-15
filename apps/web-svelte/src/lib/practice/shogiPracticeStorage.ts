import { sides } from "@tetraboard/shogi";
import { shogiReplayEventSchema } from "@tetraboard/protocol";
import { shogiPractice, type ShogiPracticeMatch } from "./shogiPracticeGame.ts";
import {
  createPracticeStorage,
  isLocalId,
  isRecord,
  readMatchMetadata,
} from "./practiceStorage.ts";

export const shogiPracticeStorage = createPracticeStorage<ShogiPracticeMatch>("shogi", {
  snapshot({ id, humanSide, level, startedAtMs, entry, endReported, state, events }) {
    return {
      id,
      humanSide,
      level,
      startedAtMs,
      entry,
      endReported,
      players: state.players,
      events,
    };
  },
  async restore(value, signal) {
    const metadata = readMatchMetadata(value);
    const humanSide = sides.find((side) => side === value.humanSide);
    if (
      !metadata ||
      metadata.mode !== "singles" ||
      !humanSide ||
      !isRecord(value.players) ||
      !Array.isArray(value.events)
    )
      return null;
    const { south, north } = value.players;
    if (!isLocalId(south) || !isLocalId(north) || south === north) return null;

    let match = shogiPractice.initializePracticeMatch({ ...metadata, humanSide }, { south, north });
    const repetitions = { ...match.state.repetitions };
    const events: ShogiPracticeMatch["events"][number][] = [];
    let sliceStarted = performance.now();
    for (const rawEvent of value.events as unknown[]) {
      const parsed = shogiReplayEventSchema.safeParse(rawEvent);
      if (!parsed.success) return null;
      const event = parsed.data;
      const current = { ...match, state: { ...match.state, repetitions: {} }, events: [] };
      const next = applyShogiPracticeEvent(current, event, (key) => repetitions[key]);
      if (next === current) return null;
      Object.assign(repetitions, next.state.repetitions);
      events.push(...next.events);
      match = next;
      if (performance.now() - sliceStarted >= 12) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        signal?.throwIfAborted();
        sliceStarted = performance.now();
      }
    }
    return { ...match, state: { ...match.state, repetitions }, events };
  },
});

export function applyShogiPracticeEvent(
  match: ShogiPracticeMatch,
  event: ShogiPracticeMatch["events"][number],
  history?: Parameters<typeof shogiPractice.applyHumanAction>[2],
): ShogiPracticeMatch {
  if (event.side !== match.state.turn) return match;
  if (event.type === "eliminate") {
    return event.reason === "resigned" ? shogiPractice.resign(match, history) : match;
  }
  if (event.type === "drawProposal") return match;
  const apply =
    event.side === match.humanSide ? shogiPractice.applyHumanAction : shogiPractice.applyCpuAction;
  return apply(
    match,
    event.type === "declaration" ? { type: "declaration" } : event.action,
    history,
  );
}
