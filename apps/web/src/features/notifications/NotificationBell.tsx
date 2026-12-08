import { Suspense, useEffect, useRef, useState } from "react";
import { AppButton } from "../../shared/ui/AppButton";
import { AppIcon } from "../../shared/ui/AppIcon";
import { useNotificationCenter } from "./NotificationContext";
import { NotificationDialog, preloadNotificationDialog } from "./notificationDialogLoader";

export function NotificationBell() {
  const center = useNotificationCenter();
  const [openFor, setOpenFor] = useState<string | null>(null);
  const anchor = useRef<HTMLButtonElement>(null);
  const register = center?.registerHeader;
  useEffect(() => register?.(), [register]);
  const identity = center?.identity;
  const open = Boolean(identity && openFor === identity);
  function close() {
    setOpenFor(null);
    requestAnimationFrame(() => anchor.current?.focus({ preventScroll: true }));
  }
  return (
    <>
      <AppButton
        ref={anchor}
        appearance="quiet"
        size="compact"
        isIconOnly
        isDisabled={Boolean(center && !identity)}
        aria-label={center?.hasUnread ? "お知らせ（未読あり）" : "お知らせ"}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="relative size-11 min-w-11 p-0"
        onHoverStart={preloadNotificationDialog}
        onFocus={preloadNotificationDialog}
        onPress={() => setOpenFor(identity ?? null)}
      >
        <AppIcon name="bell" />
        {center?.hasUnread && (
          <span
            aria-hidden="true"
            className="absolute right-2 top-2 size-2 rounded-full bg-red-600"
          />
        )}
      </AppButton>
      {center?.error && (
        <span role="status" className="sr-only">
          {center.error}
        </span>
      )}
      {open && center && identity && (
        <Suspense
          fallback={
            <span role="status" className="sr-only">
              お知らせを読み込んでいます…
            </span>
          }
        >
          <NotificationDialog key={identity} center={center} onClose={close} />
        </Suspense>
      )}
    </>
  );
}
