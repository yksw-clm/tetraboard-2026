import { preloadableComponent } from "../../shared/ui/preloadableComponent";

export const [NotificationDialog, preloadNotificationDialog] = preloadableComponent(
  async () => (await import("./NotificationDialog")).NotificationDialog,
);
