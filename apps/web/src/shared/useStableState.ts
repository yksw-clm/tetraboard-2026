import { useCallback, useRef, useState, type SetStateAction } from "react";

// 取得の応答が連続しても、直前の更新と同じ値なら React に更新を送らずに済みます。
export function useStableState<T>(initial: T | (() => T)) {
  const [value, setValue] = useState(initial);
  const latest = useRef(value);
  const update = useCallback((action: SetStateAction<T>) => {
    const previous = latest.current;
    const next = typeof action === "function" ? (action as (value: T) => T)(previous) : action;
    if (Object.is(previous, next)) return;
    latest.current = next;
    setValue(() => next);
  }, []);
  return [value, update] as const;
}
