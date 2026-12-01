import type { AccountProfile } from "@tetraboard/protocol";

export function getRoomEntryProfile(user: AccountProfile | null): AccountProfile | null {
  return user && (!user.isGuest || user.nameCustomized) ? user : null;
}
