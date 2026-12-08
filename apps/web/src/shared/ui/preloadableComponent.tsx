import { lazy, useState, type ComponentType } from "react";

export function preloadableComponent<Props extends object>(
  importComponent: () => Promise<ComponentType<Props>>,
) {
  let pending: Promise<{ default: ComponentType<Props> }> | undefined;
  let loaded: ComponentType<Props> | undefined;
  const load = () =>
    (pending ??= importComponent().then((component) => {
      loaded = component;
      return { default: component };
    }));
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
