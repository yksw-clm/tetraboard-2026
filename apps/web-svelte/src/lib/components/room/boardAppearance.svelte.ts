import { getContext, setContext, untrack } from "svelte";
import type { GameId, SupporterMembership } from "@tetraboard/protocol";
import { isShogiAppearanceId } from "@tetraboard/shogi-ui/presentation";
import { getGomokuPalette } from "#lib/board/gomoku/palettes.ts";
import { reversiAppearanceLabels } from "#lib/board/reversi/appearance.ts";
import { latestSessionCheck, loadSession, session } from "#lib/client/session.svelte.ts";

const context = Symbol("boardAppearance");
type Family = "shogi" | "reversi" | "gomoku";
const families = {
  shogi: "shogi",
  "four-shogi": "shogi",
  reversi: "reversi",
  "four-reversi": "reversi",
  gomoku: "gomoku",
  "four-gomoku": "gomoku",
} as const satisfies Record<GameId, Family>;
const interval = 60_000;
const timeout = 10_000;

function read(key: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
    if (value && typeof value === "object" && !Array.isArray(value))
      return value as Record<string, unknown>;
  } catch {
    /* 読み取れない場合は標準を使う。 */
  }
  return {};
}

function valid(family: Family, value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (family === "shogi") return isShogiAppearanceId(value);
  if (family === "reversi") return Object.hasOwn(reversiAppearanceLabels, value);
  return Boolean(getGomokuPalette(value));
}

function viewer() {
  const state = session.current;
  return state.status === "signed-in" && !state.user.isGuest ? state.user : undefined;
}

export function provideBoardAppearance(game: GameId) {
  const family = families[game];
  let visible = $state(true);
  let settingsOpen = $state(false);
  let expires = $state(0);
  let saved = $state("classic");
  let checking = $state(false);
  let rechecking = $state(false);
  // 初回の確認中だけ盤を伏せる。再照会では表示済みの盤を取り除かない。
  let displayed = $state(false);
  const pending = $derived(
    !displayed && (session.current.status === "loading" || (checking && saved !== "classic")),
  );
  const profileId = $derived(viewer()?.profileId);
  const ref = $derived(viewer()?.viewerRef);
  const key = $derived(profileId ? "tetraboard:appearance:v1:" + profileId : undefined);
  const active = $derived(expires > Date.now());
  const selected = $derived(active ? saved : "classic");
  const watching = $derived(visible || settingsOpen);
  let reschedule: ((watching: boolean) => void) | undefined;
  let unsaved: string | undefined;

  $effect(() => {
    const storageKey = key;
    unsaved = undefined;
    function update(event?: StorageEvent) {
      if (event && event.key !== null && event.key !== storageKey) return;
      const value = storageKey ? read(storageKey)[family] : undefined;
      saved = unsaved ?? (valid(family, value) ? value : "classic");
    }
    update();
    window.addEventListener("storage", update);
    return () => window.removeEventListener("storage", update);
  });

  $effect(() => {
    const id = profileId,
      viewerRef = ref;
    expires = 0;
    checking = false;
    rechecking = false;
    if (!id) return;
    if (!viewerRef) {
      if (!latestSessionCheck()?.pending) void loadSession(fetch, true);
      return;
    }
    let stopped = false;
    let request: AbortController | undefined;
    let due = Infinity;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let periodic = false;
    function current() {
      return !stopped && viewer()?.profileId === id && viewer()?.viewerRef === viewerRef;
    }
    function schedule(observed = watching) {
      const canPoll = observed && document.visibilityState === "visible";
      clearTimeout(timer);
      if (!current()) return;
      if (periodic && !canPoll) {
        request?.abort();
        request = undefined;
        periodic = false;
      }
      const expiry = expires ? expires - Date.now() : Infinity;
      const poll = !rechecking && !request && canPoll ? due - performance.now() : Infinity;
      const delay = Math.min(expiry, poll);
      if (Number.isFinite(delay))
        timer = setTimeout(
          () => {
            if (expires && expires <= Date.now()) {
              expires = 0;
              if (!rechecking) void verify(false);
            } else if (performance.now() >= due && canPoll) void verify(true);
            else schedule();
          },
          Math.max(0, Math.min(delay, 2147483647)),
        );
    }
    async function verify(poll: boolean) {
      if (!current()) return;
      request?.abort();
      const controller = new AbortController();
      request = controller;
      periodic = poll;
      checking = !expires;
      // 照会の応答を待つ間も、確認済みの期限を過ぎたら標準に戻す。
      schedule();
      const start = performance.now();
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(timeout)]);
      let until = 0;
      try {
        const response = await fetch("/api/account/supporter", {
          cache: "no-store",
          credentials: "same-origin",
          signal,
        });
        const result: SupporterMembership | null = response.ok ? await response.json() : null;
        if (
          !signal.aborted &&
          performance.now() - start < timeout &&
          result &&
          result.viewerRef === viewerRef &&
          result.active === true
        ) {
          const end = result.until === null ? Infinity : Date.parse(result.until);
          if (end > Date.now()) until = end;
        }
      } catch {
        /* 会員資格を確認できないときは標準へ戻す。 */
      }
      if (!current() || controller.signal.aborted) return;
      request = undefined;
      periodic = false;
      checking = false;
      rechecking = false;
      expires = until;
      due = until ? start + interval : Infinity;
      schedule();
    }
    function refresh() {
      if (!current()) return;
      if (document.hidden) {
        schedule();
        return;
      }
      const check = latestSessionCheck();
      if (!check?.pending) {
        void verify(false);
        return;
      }
      request?.abort();
      rechecking = true;
      periodic = false;
      schedule();
      void check.promise.then((ok) => {
        if (!current()) return;
        if (check !== latestSessionCheck()) {
          refresh();
          return;
        }
        if (ok) void verify(false);
        else {
          expires = 0;
          rechecking = false;
          checking = false;
          due = Infinity;
          schedule();
        }
      });
    }
    function focus() {
      queueMicrotask(refresh);
    }
    function hide() {
      request?.abort();
      clearTimeout(timer);
      expires = 0;
    }
    reschedule = schedule;
    untrack(() => void verify(false));
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", focus);
    window.addEventListener("pagehide", hide);
    return () => {
      stopped = true;
      reschedule = undefined;
      hide();
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("focus", focus);
      document.removeEventListener("visibilitychange", refresh);
    };
  });
  $effect(() => {
    const observed = watching;
    untrack(() => reschedule?.(observed));
  });

  $effect(() => {
    if (!pending) displayed = true;
  });

  return setContext(context, {
    family,
    get available() {
      return active && !rechecking;
    },
    get selected() {
      return selected;
    },
    get pending() {
      return pending;
    },
    get shogi() {
      return isShogiAppearanceId(selected) ? selected : "classic";
    },
    get reversi() {
      return selected === "slate" || selected === "walnut" ? selected : "classic";
    },
    setVisible(value: boolean) {
      visible = value;
    },
    setSettingsOpen(value: boolean) {
      settingsOpen = value;
    },
    select(value: string) {
      if (!key || expires <= Date.now() || rechecking || !valid(family, value)) return;
      try {
        localStorage.setItem(key, JSON.stringify({ ...read(key), [family]: value }));
        unsaved = undefined;
      } catch {
        unsaved = value;
      }
      saved = value;
    },
  });
}
export function useBoardAppearance() {
  return getContext<ReturnType<typeof provideBoardAppearance> | undefined>(context);
}
