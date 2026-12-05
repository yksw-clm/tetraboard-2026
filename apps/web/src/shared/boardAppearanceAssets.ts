import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { isShogiAppearanceId, type ShogiAppearanceId } from "@tetraboard/shogi-ui/presentation";
import type { ShogiSprites } from "@tetraboard/shogi-ui/images";
import type { BoardAppearanceFamily } from "./boardAppearance";
import { loadReversiAppearanceStyles } from "./reversiAppearance";

type Prepared = true | ShogiSprites;
type PreparationResult = Prepared | false | undefined;
type ExtraShogiAppearance = Exclude<ShogiAppearanceId, "classic">;
const stores = new WeakMap<object, ReturnType<typeof createAssetStore>>();

function assetKey(family: BoardAppearanceFamily, selected: string, standard: boolean) {
  return family === "reversi" ? family : `${selected}:${standard}`;
}

function createAssetStore() {
  const assets = new Map<string, Prepared>();
  const pending = new Map<string, Promise<PreparationResult>>();
  const shogiSets = new Map<ExtraShogiAppearance, Promise<ShogiSprites>>();
  const listeners = new Set<() => void>();

  async function load(
    family: BoardAppearanceFamily,
    selected: string,
    standard: boolean,
    canPrepare: () => boolean,
  ) {
    if (family === "reversi") return loadReversiAppearanceStyles();
    if (!isShogiAppearanceId(selected) || selected === "classic") return false;
    const { loadShogiSprites, prepareShogiSprites } = await import("@tetraboard/shogi-ui/images");
    if (!canPrepare()) return undefined;
    let set = shogiSets.get(selected);
    if (!set) {
      set = loadShogiSprites(selected).catch((error: unknown) => {
        shogiSets.delete(selected);
        throw error;
      });
      shogiSets.set(selected, set);
    }
    const sprites = await set;
    if (!canPrepare()) return undefined;
    return (await prepareShogiSprites(sprites, standard)) ? sprites : false;
  }

  return {
    get: (key: string) => assets.get(key),
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    prepare(
      family: BoardAppearanceFamily,
      selected: string,
      standard: boolean,
      canPrepare: () => boolean,
    ) {
      if (!canPrepare()) return Promise.resolve(undefined);
      const key = assetKey(family, selected, standard);
      const cached = assets.get(key);
      if (cached) return Promise.resolve(cached);
      const existing = pending.get(key);
      if (existing) return existing;
      const task = load(family, selected, standard, canPrepare)
        .catch(() => false as const)
        .then((result) => {
          pending.delete(key);
          if (result) {
            assets.set(key, result);
            for (const listener of listeners) listener();
          }
          return result;
        });
      pending.set(key, task);
      return task;
    },
  };
}

function assetStore(scope: object) {
  const existing = stores.get(scope);
  if (existing) return existing;
  const store = createAssetStore();
  stores.set(scope, store);
  return store;
}

function needsAssets(family: BoardAppearanceFamily, selected: string) {
  return selected !== "classic" && family !== "gomoku";
}

export function prepareSavedAppearance(
  scope: object,
  family: BoardAppearanceFamily,
  selected: string,
  canPrepare: () => boolean,
) {
  if (!needsAssets(family, selected)) return;
  const store = assetStore(scope);
  void store.prepare(family, selected, false, canPrepare);
  if (family === "shogi") void store.prepare(family, selected, true, canPrepare);
}

const noSubscription = () => () => {};
const ready = () => true as const;
export function usePreparedBoardAppearance(
  scope: object | null,
  page: string,
  family: BoardAppearanceFamily,
  selected: string,
  standard: boolean,
  canPrepare: () => boolean,
): Prepared | false | undefined {
  const store = useMemo(() => scope && assetStore(scope), [scope]);
  const key = assetKey(family, selected, standard);
  const needsPreparation = Boolean(store && needsAssets(family, selected));
  const [failure, setFailure] = useState<{ store: typeof store; page: string; keys: string[] }>();
  const failed = failure?.store === store && failure?.page === page && failure.keys.includes(key);
  const prepared = useSyncExternalStore(
    store ? store.subscribe : noSubscription,
    () => (needsPreparation ? store?.get(key) : true),
    ready,
  );
  useEffect(() => {
    if (!needsPreparation || !store || failed) return;
    let current = true;
    void store.prepare(family, selected, standard, canPrepare).then((result) => {
      if (result !== false || !current || !canPrepare()) return;
      setFailure((previous) => ({
        store,
        page,
        keys: previous?.store === store && previous.page === page ? [...previous.keys, key] : [key],
      }));
    });
    return () => {
      current = false;
    };
  }, [canPrepare, failed, family, key, needsPreparation, page, selected, standard, store]);
  return failed ? false : prepared;
}
