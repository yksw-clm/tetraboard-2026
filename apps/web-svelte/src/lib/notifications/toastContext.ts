import { createContext } from "svelte";
import type { ToastQueue } from "./toastQueue.ts";
export const [useAppToastQueue, setAppToastQueue] = createContext<ToastQueue>();
