import { avatarPresetUrl, type Room, type AccountProfile } from "@tetraboard/protocol";
import type { BoardMotionContext } from "../board/motion.svelte.ts";
import type { PracticeIdentity } from "./twoPlayerPracticeRoom.ts";

export function practiceRoom<Match, R extends Room>(
  match: Match | null,
  user:
    | (Pick<AccountProfile, "isGuest" | "name" | "avatarUrl"> &
        Partial<Pick<AccountProfile, "avatarPresetId">>)
    | null,
  toRoomView: (match: Match, identity?: PracticeIdentity) => R,
) {
  const profile = user && !user.isGuest ? user : null;
  const name = profile?.name;
  const avatarUrl =
    profile?.avatarUrl ??
    (profile?.avatarPresetId ? avatarPresetUrl(profile.avatarPresetId) : null);
  const room = match && toRoomView(match, name === undefined ? undefined : { name, avatarUrl });
  return { room, registered: profile !== null };
}

export function practiceBoardMotion(
  { id, state }: { id: string; state: { moveNumber: number } },
  replay: { frame: unknown; index: number; frames: readonly unknown[] },
): BoardMotionContext | null {
  return replay.frame !== null && replay.index !== replay.frames.length - 1
    ? null
    : { scope: id, moveNumber: state.moveNumber };
}
