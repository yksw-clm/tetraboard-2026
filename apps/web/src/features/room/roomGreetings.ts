import type { Room } from "@tetraboard/protocol";
import { registrationMatchId } from "../account/guestRegistration";

export const roomGreetings = ["よろしくお願いします", "ありがとうございました"] as const;

export function getRoomGreeting(room: Room, sentGreetings: ReadonlySet<string>) {
  const text = room.status === "playing" || !room.lastRound ? roomGreetings[0] : roomGreetings[1];
  const round =
    room.status === "playing"
      ? room.roundId
      : room.lastRound
        ? (registrationMatchId(room) ?? "legacy")
        : "waiting";
  const key = JSON.stringify([room.instanceId, round, text]);
  const waitingKey = JSON.stringify([room.instanceId, "waiting", roomGreetings[0]]);
  const bindWaiting = room.status === "playing" && sentGreetings.has(waitingKey);
  return { text, key, sent: sentGreetings.has(key) || bindWaiting, waitingKey, bindWaiting };
}
