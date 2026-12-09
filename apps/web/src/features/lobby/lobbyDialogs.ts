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

/**
 * ゲームのロビーのダイアログを、初回表示の後に先読みします。
 * 読み込み待ちが出ると React が代替表示を 300ms 以上保つため、触れる前に読み終えます。
 */
export function preloadGameLobbyDialogs() {
  return Promise.all([
    preloadRoomEntryDialog(),
    preloadPracticeLevelDialog(),
    preloadHowToPlayDialog(),
  ]);
}

/** レート戦のあるゲームのロビーでは、マッチングも先読みします。 */
export function preloadRatedGameLobbyDialogs() {
  return Promise.all([preloadGameLobbyDialogs(), preloadRatedMatchmakingDialog()]);
}
