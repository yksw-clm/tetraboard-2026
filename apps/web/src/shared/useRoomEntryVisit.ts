import { useContext, useLayoutEffect, useRef } from "react";
import { UNSAFE_DataRouterContext, useLocation } from "react-router";

export function useRoomEntryVisit() {
  const { key } = useLocation();
  const router = useContext(UNSAFE_DataRouterContext)?.router;
  const visit = useRef<object | null>(null);

  useLayoutEffect(() => {
    // 遷移先の loader を待つ間も、表示中の履歴項目から始めた入室は無効にします。
    const updateVisit = () => {
      if (router && (router.state.location.key !== key || router.state.navigation.location)) {
        visit.current = null;
      } else {
        visit.current ??= {};
      }
    };
    updateVisit();
    const unsubscribe = router?.subscribe(updateVisit);
    return () => {
      unsubscribe?.();
      visit.current = null;
    };
  }, [key, router]);

  return visit;
}
