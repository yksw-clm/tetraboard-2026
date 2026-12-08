const empty = { data: null, loading: true, error: false };

// 値は API のスキーマで項目の順序がそろった JSON です。
export const sameFetchedValue = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function keepFetchedValue<T>(previous: T, next: T): T {
  return sameFetchedValue(previous, next) ? previous : next;
}

export function createFetchStore<T>(key: string) {
  let snapshot: { data: T | null; loading: boolean; error: boolean } = empty;
  let fetchedAt = -Infinity;
  let pending: { controller: AbortController; promise: Promise<void> } | undefined;
  const listeners = new Set<() => void>();

  function publish(data: T | null, loading: boolean, error: boolean) {
    if (data !== snapshot.data && sameFetchedValue(data, snapshot.data)) data = snapshot.data;
    if (data === snapshot.data && loading === snapshot.loading && error === snapshot.error) return;
    snapshot = { data, loading, error };
    for (const listener of listeners) listener();
  }

  function remaining(maxAge: number) {
    const age = Date.now() - fetchedAt;
    return age < 0 ? 0 : Math.max(0, maxAge - age);
  }
  function load(fetchData: (signal: AbortSignal) => Promise<T>, maxAge = 0) {
    if (pending) return pending.promise;
    if (maxAge && remaining(maxAge)) return Promise.resolve();
    const controller = new AbortController();
    if (snapshot.data === null) publish(null, true, false);
    const fetchResult = async () => fetchData(controller.signal);
    const promise = fetchResult()
      .then((data) => {
        if (controller.signal.aborted) return;
        fetchedAt = Date.now();
        publish(data, false, false);
      })
      .catch(() => {
        if (!controller.signal.aborted) publish(snapshot.data, false, true);
      })
      .finally(() => {
        if (!controller.signal.aborted) pending = undefined;
      });
    pending = { controller, promise };
    return promise;
  }

  function cancel() {
    pending?.controller.abort();
    pending = undefined;
  }

  function invalidate() {
    cancel();
    fetchedAt = -Infinity;
  }

  function reset() {
    invalidate();
    publish(null, true, false);
  }

  return {
    key,
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    load,
    remaining,
    cancel,
    invalidate,
    reset,
    retry(fetchData: (signal: AbortSignal) => Promise<T>) {
      if (!pending) reset();
      return load(fetchData);
    },
    update(change: (data: T) => T) {
      if (snapshot.data !== null) publish(change(snapshot.data), false, snapshot.error);
    },
  };
}

export function watchFetchOnReturn(wake: () => void) {
  document.addEventListener("visibilitychange", wake);
  window.addEventListener("focus", wake);
  return () => {
    document.removeEventListener("visibilitychange", wake);
    window.removeEventListener("focus", wake);
  };
}

export function pollFetch(
  wake: () => Promise<void> | undefined,
  remaining: () => number,
  interval: number,
) {
  let stopped = false;
  let timer = setTimeout(tick, interval);
  function tick() {
    const delay = remaining();
    if (delay) timer = setTimeout(tick, delay);
    else
      void Promise.resolve(wake()).then(() => {
        if (!stopped) timer = setTimeout(tick, interval);
      });
  }
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
