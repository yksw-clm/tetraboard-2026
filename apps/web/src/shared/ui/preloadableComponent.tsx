import { lazy, useEffect, useState, type ComponentType } from "react";

export function preloadableComponent<Props extends object>(
  importComponent: () => Promise<ComponentType<Props>>,
) {
  let pending: Promise<{ default: ComponentType<Props> }> | undefined;
  let loaded: ComponentType<Props> | undefined;
  const load = () =>
    (pending ??= importComponent().then(
      (component) => {
        loaded = component;
        return { default: component };
      },
      (error: unknown) => {
        // 先読みの失敗を残さず、開くときに読み込み直します。
        pending = undefined;
        throw error;
      },
    ));
  const LazyComponent = lazy(load);

  function Component(props: Props) {
    // 先読み済みならすぐ表示し、同じ表示中はコンポーネントの型を保ちます。
    const [View] = useState(() => loaded ?? LazyComponent);
    return <View {...props} />;
  }

  function preload() {
    // 先読み中は画面に影響させず、開くときにルートのエラー境界で扱います。
    return load().catch(() => {});
  }

  return [Component, preload] as const;
}

/** 初回表示の後、ブラウザーが空いたときに先読みします。`preload` はモジュールで固定した関数を渡します。 */
export function useIdlePreload(preload: () => unknown): void {
  useEffect(() => {
    const run = () => void preload();
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(run, { timeout: 3000 });
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(run, 1500);
    return () => window.clearTimeout(id);
  }, [preload]);
}
