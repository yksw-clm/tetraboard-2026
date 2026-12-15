function cacheRequest<K, T>(read: (key: K) => Promise<T>) {
  const requests = new Map<K, Promise<T>>();
  const cachedRead = (key: K) => {
    const cached = requests.get(key);
    if (cached) return cached;
    const request = read(key).catch((error: unknown) => {
      if (requests.get(key) === request) requests.delete(key);
      throw error;
    });
    requests.set(key, request);
    return request;
  };
  return Object.assign(cachedRead, {
    remember(key: K, data: T) {
      requests.set(key, Promise.resolve(data));
    },
  });
}
const mediaRequestLimit = 3;

function createRequestQueue() {
  let active = 0;
  const waiting: (() => void)[] = [];
  return function schedule<T>(read: () => Promise<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      function start() {
        active++;
        void read()
          .then(resolve, reject)
          .finally(() => {
            active--;
            waiting.shift()?.();
          });
      }
      if (active < mediaRequestLimit) start();
      else waiting.push(start);
    });
  };
}

export function createBoardMedia(schedule = createRequestQueue()) {
  const controller = new AbortController();
  const enqueue = <T>(read: (signal: AbortSignal) => Promise<T>) =>
    schedule(async () => {
      controller.signal.throwIfAborted();
      return read(AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]));
    });
  const match = cacheRequest((id: string) =>
    enqueue(async (signal) => {
      const { readBoardMatch } = await import("./mediaRequests.ts");
      return readBoardMatch(id, signal);
    }),
  );
  return {
    schedule,
    cancel: () => controller.abort(),
    match,
    tournament: cacheRequest((id: number) =>
      enqueue(async (signal) => {
        const { readBoardTournamentName } = await import("./mediaRequests.ts");
        return readBoardTournamentName(id, signal);
      }),
    ),
    attachment: cacheRequest(async (id: string) => {
      const [record, { loadAttachmentFrames }] = await Promise.all([
        match(id),
        import("./frames.ts"),
      ]);
      return enqueue((signal) => loadAttachmentFrames(record, signal));
    }),
  };
}

export type Media = ReturnType<typeof createBoardMedia>;
export function near(node: HTMLElement, show: () => void) {
  if (!window.IntersectionObserver) {
    show();
    return;
  }
  const observer = new window.IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        observer.disconnect();
        show();
      }
    },
    { rootMargin: "200px" },
  );
  observer.observe(node);
  return { destroy: () => observer.disconnect() };
}
