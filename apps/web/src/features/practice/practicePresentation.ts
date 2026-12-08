import { useMemo } from "react";
import { avatarPresetUrl, type Room } from "@tetraboard/protocol";
import { useAccount } from "../account/useAccount";
import type { BoardMotionContext } from "../room/boardMotion";
import type { PracticeIdentity } from "./twoPlayerPracticeRoom";

export function usePracticeRoom<Match, R extends Room>(
  match: Match | undefined,
  toRoomView: (match: Match, identity?: PracticeIdentity) => R,
) {
  const { user } = useAccount();
  const profile = user && !user.isGuest ? user : null;
  const name = profile?.name;
  const avatarUrl =
    profile?.avatarUrl ??
    (profile?.avatarPresetId ? avatarPresetUrl(profile.avatarPresetId) : null);
  const room = useMemo(
    () => match && toRoomView(match, name === undefined ? undefined : { name, avatarUrl }),
    [match, toRoomView, name, avatarUrl],
  );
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
