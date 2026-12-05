import { expect, mock, test } from "bun:test";
import {
  appearanceSettingsKey,
  ShogiAppearanceSettingsStore,
} from "../src/shared/shogiAppearanceSettings";

function setup() {
  const saved = new Map<string, string>();
  const storage = {
    getItem: mock((key: string) => saved.get(key) ?? null),
    setItem: mock((key: string, value: string) => saved.set(key, value)),
  };
  return { saved, storage, store: new ShogiAppearanceSettingsStore(() => storage) };
}

test("将棋系の選択をアカウントごとに保存し、他の系統の値を保持する", () => {
  const { saved, storage, store } = setup();
  const key = appearanceSettingsKey("first");
  saved.set(key, '{"anotherGame":"theme"}');
  expect(store.getSnapshot("first")).toBe("classic");
  store.update("first", "futamoji");
  store.update("second", "dark");
  expect(JSON.parse(saved.get(key)!)).toEqual({ anotherGame: "theme", shogi: "futamoji" });
  const restored = new ShogiAppearanceSettingsStore(() => storage);
  expect(restored.getSnapshot("first")).toBe("futamoji");
  expect(restored.getSnapshot("second")).toBe("dark");
  expect(restored.getSnapshot("third")).toBe("classic");
});

test.each(["{", "null", "[]", '{"shogi":"unknown"}', '{"shogi":true}'])(
  "不正な保存値 %s は標準になる",
  (value) => {
    const { saved, store } = setup();
    saved.set(appearanceSettingsKey("first"), value);
    expect(store.getSnapshot("first")).toBe("classic");
  },
);

test("保存先にアクセスできないときも変更を保持し、次に保存できた値を同期する", () => {
  const saved = new Map<string, string>();
  let available = false;
  const store = new ShogiAppearanceSettingsStore(() => {
    if (!available) throw Error("保存不可");
    return {
      getItem: (key) => saved.get(key) ?? null,
      setItem: (key, value) => saved.set(key, value),
    };
  });
  const key = appearanceSettingsKey("first");
  expect(store.getSnapshot("first")).toBe("classic");
  store.update("first", "dark");
  store.sync(key, '{"shogi":"classic"}');
  expect(store.getSnapshot("first")).toBe("dark");
  expect(store.getSnapshot("second")).toBe("classic");
  available = true;
  store.update("first", "futamoji");
  expect(saved.get(key)).toBe('{"shogi":"futamoji"}');
  store.sync(key, '{"shogi":"dark"}');
  expect(store.getSnapshot("first")).toBe("dark");
});

test("別タブによる更新・項目削除・全削除を購読中の画面に反映する", () => {
  const { store } = setup();
  const first = appearanceSettingsKey("first");
  store.update("first", "futamoji");
  store.update("second", "dark");
  const seen: string[] = [];
  const unsubscribe = store.subscribe(() => seen.push(store.getSnapshot("first")));
  store.sync(first, '{"shogi":"dark"}');
  expect(store.getSnapshot("second")).toBe("dark");
  store.sync(first, null);
  store.sync(null, null);
  expect(store.getSnapshot("second")).toBe("classic");
  unsubscribe();
  store.sync(first, '{"shogi":"futamoji"}');
  expect(seen).toEqual(["dark", "classic", "classic"]);
});

test("本人のIDがないときは保存領域を読み書きしない", () => {
  const { storage, store } = setup();
  expect(store.getSnapshot(null)).toBe("classic");
  store.update(null, "dark");
  expect(storage.getItem).not.toHaveBeenCalled();
  expect(storage.setItem).not.toHaveBeenCalled();
});
