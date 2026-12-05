import type { ReactNode } from "react";
import { SupporterFrameContext, useSupporterAvatarFrame } from "./useSupporterAvatarFrame";

export function OwnAvatarFrameProvider({ children }: { children: ReactNode }) {
  const value = useSupporterAvatarFrame();
  return <SupporterFrameContext.Provider value={value}>{children}</SupporterFrameContext.Provider>;
}
