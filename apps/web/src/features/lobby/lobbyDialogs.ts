import { preloadableComponent } from "../../shared/ui/preloadableComponent";

export const [RoomEntryDialog, preloadRoomEntryDialog] = preloadableComponent(
  async () => (await import("./RoomEntryDialog")).RoomEntryDialog,
);
export const [HowToPlayDialog, preloadHowToPlayDialog] = preloadableComponent(
  async () => (await import("./HowToPlayDialog")).HowToPlayDialog,
);
export const [PracticeLevelDialog, preloadPracticeLevelDialog] = preloadableComponent(
  async () => (await import("./PracticeLevelDialog")).PracticeLevelDialog,
);
export const [RatedMatchmakingDialog, preloadRatedMatchmakingDialog] = preloadableComponent(
  async () => (await import("../matchmaking/RatedMatchmakingDialog")).RatedMatchmakingDialog,
);
