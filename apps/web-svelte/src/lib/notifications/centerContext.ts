import { getContext, setContext } from "svelte";
import type { NotificationCenter } from "./notificationCenter.ts";
const key = Symbol("notificationCenter");
type Context = { center?: Pick<NotificationCenter, "readAnnouncement"> };
export function provideNotifications(context: Context) {
  setContext(key, context);
}
export function useNotifications() {
  return getContext<Context | undefined>(key);
}
