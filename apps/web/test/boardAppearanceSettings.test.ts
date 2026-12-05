import { expect, mock, test } from "bun:test";
import {
  appearanceSettingsKey,
  BoardAppearanceSettingsStore,
} from "../src/shared/boardAppearanceSettings";

function setup() {
  const saved = new Map<string, string>();
  const storage = {
    getItem: mock((key: string) => saved.get(key) ?? null),
    setItem: mock((key: string, value: string) => saved.set(key, value)),
  };
  return { saved, storage, store: new BoardAppearanceSettingsStore(() => storage) };
}

test("将棋系の選択をアカウントごとに保存し、他の系統の値を保持する", () => {
  const { saved, storage, store } = setup();
  const key = appearanceSettingsKey("first");
  saved.set(key, '{"anotherGame":"theme"}');
  expect(store.getSnapshot("first", "shogi")).toBe("classic");
  store.update("first", "shogi", "futamoji");
  store.update("second", "shogi", "dark");
  expect(JSON.parse(saved.get(key)!)).toEqual({ anotherGame: "theme", shogi: "futamoji" });
  const restored = new BoardAppearanceSettingsStore(() => storage);
  expect(restored.getSnapshot("first", "shogi")).toBe("futamoji");
  expect(restored.getSnapshot("second", "shogi")).toBe("dark");
  expect(restored.getSnapshot("third", "shogi")).toBe("classic");
});

test.each(["{", "null", "[]", '{"shogi":"unknown"}', '{"shogi":true}'])(
  "不正な保存値 %s は標準になる",
  (value) => {
    const { saved, store } = setup();
    saved.set(appearanceSettingsKey("first"), value);
    expect(store.getSnapshot("first", "shogi")).toBe("classic");
  },
);

test("保存先にアクセスできないときも変更を保持し、次に保存できた値を同期する", () => {
  const saved = new Map<string, string>();
  let available = false;
  const store = new BoardAppearanceSettingsStore(() => {
    if (!available) throw Error("保存不可");
    return {
      getItem: (key) => saved.get(key) ?? null,
      setItem: (key, value) => saved.set(key, value),
    };
  });
  const key = appearanceSettingsKey("first");
  expect(store.getSnapshot("first", "shogi")).toBe("classic");
  store.update("first", "shogi", "dark");
  store.sync(key, '{"shogi":"classic"}');
  expect(store.getSnapshot("first", "shogi")).toBe("dark");
  expect(store.getSnapshot("second", "shogi")).toBe("classic");
  available = true;
  store.update("first", "shogi", "futamoji");
  expect(saved.get(key)).toBe('{"shogi":"futamoji"}');
  store.sync(key, '{"shogi":"dark"}');
  expect(store.getSnapshot("first", "shogi")).toBe("dark");
});

test("別タブによる更新・項目削除・全削除を購読中の画面に反映する", () => {
  const { store } = setup();
  const first = appearanceSettingsKey("first");
  store.update("first", "shogi", "futamoji");
  store.update("second", "shogi", "dark");
  const seen: string[] = [];
  const unsubscribe = store.subscribe(() => seen.push(store.getSnapshot("first", "shogi")));
  store.sync(first, '{"shogi":"dark"}');
  expect(store.getSnapshot("second", "shogi")).toBe("dark");
  store.sync(first, null);
  store.sync(null, null);
  expect(store.getSnapshot("second", "shogi")).toBe("classic");
  unsubscribe();
  store.sync(first, '{"shogi":"futamoji"}');
  expect(seen).toEqual(["dark", "classic", "classic"]);
});

test("本人のIDがないときは保存領域を読み書きしない", () => {
  const { storage, store } = setup();
  expect(store.getSnapshot(null, "shogi")).toBe("classic");
  store.update(null, "shogi", "dark");
  expect(storage.getItem).not.toHaveBeenCalled();
  expect(storage.setItem).not.toHaveBeenCalled();
});

test("旧将棋設定を読み、リバーシの書き込みでは保存先の最新の別項目を保持する", () => {
  const { saved, store } = setup();
  const key = appearanceSettingsKey("first");
  saved.set(key, '{"shogi":"futamoji"}');
  expect(store.getSnapshot("first", "shogi")).toBe("futamoji");
  expect(store.getSnapshot("first", "reversi")).toBe("classic");

  saved.set(key, '{"shogi":"dark","future":{"selection":"light"}}');
  store.update("first", "reversi", "walnut");
  expect(JSON.parse(saved.get(key)!)).toEqual({
    shogi: "dark",
    reversi: "walnut",
    future: { selection: "light" },
  });
  expect(store.getSnapshot("first", "shogi")).toBe("dark");
  expect(store.getSnapshot("first", "reversi")).toBe("walnut");
});

test("異なる系統のIDを標準として読み、選択イベントでも保存しない", () => {
  const { saved, storage, store } = setup();
  const key = appearanceSettingsKey("first");
  saved.set(key, '{"shogi":"walnut","reversi":"dark"}');
  expect(store.getSnapshot("first", "shogi")).toBe("classic");
  expect(store.getSnapshot("first", "reversi")).toBe("classic");
  store.update("first", "reversi", "futamoji");
  store.update("first", "reversi", "constructor");
  expect(storage.setItem).not.toHaveBeenCalled();
});

test("保存の失敗は選んだ系統に限って保持し、別タブの変更は他の系統に反映する", () => {
  const { saved, storage, store } = setup();
  const key = appearanceSettingsKey("first");
  saved.set(key, '{"shogi":"dark","reversi":"slate"}');
  storage.setItem.mockImplementationOnce(() => {
    throw new Error("保存不可");
  });
  store.update("first", "reversi", "walnut");
  const fromOtherTab = '{"shogi":"futamoji","reversi":"classic"}';
  saved.set(key, fromOtherTab);
  store.sync(key, fromOtherTab);
  expect(store.getSnapshot("first", "reversi")).toBe("walnut");
  expect(store.getSnapshot("first", "shogi")).toBe("futamoji");

  store.update("first", "shogi", "dark");
  expect(store.getSnapshot("first", "reversi")).toBe("walnut");
  expect(JSON.parse(saved.get(key)!)).toEqual({ shogi: "dark", reversi: "classic" });
  store.update("first", "reversi", "slate");
  expect(JSON.parse(saved.get(key)!)).toEqual({ shogi: "dark", reversi: "slate" });
  store.sync(null, null);
  expect(store.getSnapshot("first", "reversi")).toBe("classic");
});
