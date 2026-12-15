// 詳細と全順位は5秒、進行中の部屋は10秒ごと。非表示中の新しい取得を止めます。
export function poll(refresh: () => void, interval = 5000, pause?: () => void) {
  const visible = () => {
    if (document.visibilityState === "visible") refresh();
    else pause?.();
  };
  const timer = setTimeout(refresh, 0);
  const repeat = setInterval(visible, interval);
  document.addEventListener("visibilitychange", visible);
  return () => {
    clearTimeout(timer);
    clearInterval(repeat);
    document.removeEventListener("visibilitychange", visible);
  };
}
