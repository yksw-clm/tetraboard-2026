import { useCallback, useEffect, useRef, useState } from "react";
import { setRoomJoinNoticeTitle } from "../../seo/pageMetadata";

type JoinNoticePermission = NotificationPermission | "unavailable";

function readPermission(): JoinNoticePermission {
  const api = window.Notification;
  if (typeof api !== "function" || typeof api.requestPermission !== "function")
    return "unavailable";
  return api.permission;
}

function showNotification(name: string): void {
  try {
    const notification = new window.Notification("参加者が来ました", {
      body: `${name}さんが参加しました`,
    });
    notification.onclick = () => {
      window.focus();
      notification.close();
    };
  } catch {
    // ブラウザが通知を表示できない場合も、タブ名で知らせます。
  }
}

export function useRoomJoinNotice(instanceId: string) {
  const [permission, setPermission] = useState(readPermission);
  const count = useRef(0);

  useEffect(() => {
    const clear = () => {
      count.current = 0;
      setRoomJoinNoticeTitle(instanceId, null);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") clear();
      setPermission(readPermission());
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", clear);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", clear);
      clear();
    };
  }, [instanceId]);

  async function requestPermission(): Promise<void> {
    try {
      if (readPermission() === "default") await window.Notification.requestPermission();
    } catch {
      // ブラウザが許可を求められない場合も、タブ名で知らせます。
    }
    setPermission(readPermission());
  }

  const announce = useCallback(
    (names: string[]) => {
      if (names.length === 0 || document.visibilityState !== "hidden") return;
      count.current += names.length;
      setRoomJoinNoticeTitle(instanceId, `(${count.current}) 参加者が来ました`);
      if (readPermission() === "granted") {
        for (const name of names) showNotification(name);
      }
    },
    [instanceId],
  );

  return { permission, requestPermission, announce };
}
