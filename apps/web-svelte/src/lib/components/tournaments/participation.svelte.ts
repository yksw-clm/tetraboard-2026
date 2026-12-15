import {
  getTournamentSettings,
  tournamentDetailSchema,
  type TournamentDetail,
  type TournamentParticipation,
} from "@tetraboard/protocol";
import type { TournamentEntrySource } from "@tetraboard/protocol/funnel-events";
import { queueDocumentController as controller } from "#lib/client/QueueDocumentController.ts";
import { saveRoomMembershipToken } from "#lib/client/roomMembership.ts";
import { entryProfile, tournamentGuest } from "#lib/client/entrySession.ts";
import { acceptEntrySession, latestSessionCheck, session } from "#lib/client/session.svelte.ts";
import { sameFetchedValue } from "#lib/client/fetchStore.ts";
import { sendFunnelEvent } from "#lib/client/funnelEvents.ts";
import {
  claimTournamentController,
  parseTournamentData,
  readTournamentParticipation,
  request,
  tournamentOperation,
} from "./tournamentApi.ts";
import {
  clearTournamentQueue,
  createTournamentQueue,
  readTournamentQueue,
  saveTournamentQueue,
} from "./tournamentQueueStorage.ts";

const idle: TournamentParticipation = {
  entered: false,
  status: "idle",
  controller: "none",
  controllerVersion: 0,
};
type Action = "entry" | "queue" | "cancel" | "controller" | "room";

export async function sessionReady() {
  const current = session.current;
  const check = latestSessionCheck();
  if (check?.pending && !(await check.promise)) return false;
  return current === session.current && current.status !== "loading" && current.status !== "error";
}

// 本人ごとに作り直し、以前の要求から参加資格や表示を更新させません。
export function participation(
  id: number,
  identity: string | undefined,
  // 公開 ID の変更で入室タイマーを作り直さないよう、旧キーを読む時点で参照します。
  legacy: () => string | undefined,
  returning: boolean,
  update: (detail: TournamentDetail) => void,
) {
  const key = id + ":" + (identity ?? "guest");
  let detail = $state.raw<TournamentDetail>();
  let data = $state.raw<TournamentParticipation>(idle);
  let ready = $state(false);
  let pending = $state<Action | null>(null);
  let error = $state<string>();
  let message = $state<string>();
  let warning = $state<string>();
  let expired = $state(false);
  let dialog = $state(false);
  let owned = $state(false);
  let room = $state(false);
  let reading: AbortController | undefined;
  let disposed = false,
    moving = false,
    observed = false;
  let attempted: string | undefined;
  function owns(p: TournamentParticipation) {
    return (
      p.controller === "self" && controller.version(key, p.operationId) === p.controllerVersion
    );
  }
  function waiting(p: TournamentParticipation) {
    return (p.status === "waiting" || p.status === "matched") && owns(p);
  }
  function valid(tab: string) {
    return !disposed && !moving && controller.getIdentity() === tab;
  }
  async function refresh() {
    if (disposed || moving) return;
    reading?.abort();
    const requestController = new AbortController();
    reading = requestController;
    const { signal } = requestController;
    const tab = controller.getIdentity();
    try {
      const [result, status] = await Promise.allSettled([
        request("/" + id + "?includeProfiles=1", signal).then((body) => {
          const next = parseTournamentData(tournamentDetailSchema, body);
          if (!signal.aborted && valid(tab) && !sameFetchedValue(detail, next)) {
            detail = next;
            update(next);
            if (next.tournament.status !== "active") expired = false;
          }
          return next;
        }),
        identity ? readTournamentParticipation(id, signal, tab) : Promise.resolve(idle),
      ]);
      if (signal.aborted || !valid(tab)) return;
      if (result.status === "rejected") throw result.reason;
      if (status.status === "rejected") throw status.reason;
      const next = status.value;
      const saved = identity ? readTournamentQueue(id, identity, legacy()) : null;
      if (next.controller === "other") {
        controller.forget(key);
        expired = false;
      }
      if (identity && next.status === "idle") {
        if (
          next.controller !== "other" &&
          result.value.tournament.status === "active" &&
          pending !== "cancel" &&
          pending !== "queue" &&
          ((waiting(data) && !(saved?.operationId === data.operationId && saved?.hasEnteredRoom)) ||
            (!observed && saved?.hasEnteredRoom === false))
        )
          expired = true;
        if (!pending) {
          clearTournamentQueue(id, identity, legacy());
          controller.forget(key);
        }
      }
      observed = true;
      warning = undefined;
      error = undefined;
      if (!sameFetchedValue(data, next)) data = next;
      ready = true;
      owned = owns(next);
      room = Boolean(
        owned && saved && saved.operationId === next.operationId && next.roomId && next.instanceId,
      );
      if (
        next.controller === "other" &&
        saved &&
        saved.operationId === next.operationId &&
        attempted !== next.operationId
      ) {
        attempted = next.operationId;
        if (
          !returning &&
          saved.controllerVersion === next.controllerVersion &&
          controller.isReload() &&
          (await controller.acquire(key)) &&
          valid(tab) &&
          !signal.aborted
        )
          void claim(true, true);
      }
    } catch (e) {
      if (!signal.aborted && valid(tab)) {
        ready = false;
        error = e instanceof Error ? e.message : "大会を取得できませんでした。";
      }
    } finally {
      if (reading === requestController) reading = undefined;
    }
  }
  function operation() {
    if (!data.operationId || !owns(data)) return;
    return {
      operationId: data.operationId,
      controllerId: controller.getIdentity(),
      controllerVersion: data.controllerVersion,
    };
  }
  async function heartbeat() {
    const body = operation();
    if (!body || moving || data.status !== "waiting") return;
    try {
      await tournamentOperation(id, "queue", "PATCH", body);
      if (warning === body.operationId) warning = undefined;
    } catch {
      if (
        valid(body.controllerId) &&
        data.status === "waiting" &&
        data.operationId === body.operationId &&
        owns(data)
      ) {
        warning = body.operationId;
        void refresh();
      }
    }
  }
  function start() {
    const changed = () => {
      owned = false;
      room = false;
      if (!pending) void refresh();
    };
    const unsubscribe = controller.subscribe(changed);
    const visible = () => {
      if (document.visibilityState === "visible" && !pending) void refresh();
    };
    const timer = setTimeout(refresh, 0);
    const interval = setInterval(() => {
      if (!reading && !pending && (document.visibilityState === "visible" || waiting(data)))
        void refresh();
    }, 5000);
    const pulse = setInterval(heartbeat, 10000);
    document.addEventListener("visibilitychange", visible);
    return () => {
      disposed = true;
      unsubscribe();
      reading?.abort();
      clearTimeout(timer);
      clearInterval(interval);
      clearInterval(pulse);
      document.removeEventListener("visibilitychange", visible);
    };
  }
  async function perform(action: Action, run: (tab: string) => Promise<void>, leaving = false) {
    if (pending || disposed || moving) return false;
    pending = action;
    const claiming = action === "controller" || action === "room";
    if (!claiming && !leaving) message = undefined;
    reading?.abort();
    const tab = controller.getIdentity();
    try {
      if (!(await sessionReady()) || !valid(tab)) return false;
      await run(tab);
      if (!disposed && !moving && !leaving) await refresh();
      return !disposed && !moving;
    } catch (e) {
      if (!disposed && !moving) {
        message =
          e instanceof Error
            ? e.message
            : action === "controller"
              ? "引継ぎできませんでした。状態を再確認してください。"
              : action === "room"
                ? "入室できませんでした。状態を再確認してください。"
                : leaving
                  ? "待機を取り消せませんでした。"
                  : "操作を完了できませんでした。";
        await refresh();
      }
      return false;
    } finally {
      pending = null;
    }
  }
  function confirm(name: string, source: TournamentEntrySource) {
    if (!detail || data.entered) return;
    const t = detail.tournament;
    if (!["active", "upcoming"].includes(t.status) || Date.now() >= t.endsAtMs) {
      message = "大会のエントリー受付は終了しました。";
      return;
    }
    const confirmed = ready;
    return perform("entry", async () => {
      const user = session.current.status === "signed-in" ? session.current.user : null;
      const guest = entryProfile(user)
        ? null
        : await tournamentGuest(name, async () => {
            if (!(await sessionReady()) || disposed)
              throw new Error("ログイン状態を確認できません。再試行してください。");
          });
      if (disposed) return;
      await tournamentOperation(id, "entries", "POST", {});
      if (disposed) return;
      if (confirmed)
        sendFunnelEvent({
          name: "tournament_entered",
          tournamentId: id,
          game: getTournamentSettings(t).game,
          source,
        });
      dialog = false;
      if (guest) acceptEntrySession(guest);
    });
  }
  function queue() {
    if (!identity) return;
    expired = false;
    return perform("queue", async (tab) => {
      const saved =
        readTournamentQueue(id, identity, legacy()) ?? createTournamentQueue(id, identity);
      await tournamentOperation(id, "queue", "POST", {
        operationId: saved.operationId,
        token: saved.token,
        controllerId: tab,
      });
      if (!valid(tab)) return;
      controller.remember(key, saved.operationId, 1);
      saveTournamentQueue(id, identity, { ...saved, controllerVersion: 1, hasEnteredRoom: false });
      await controller.acquire(key, true);
      if (valid(tab)) controller.announce(key);
    });
  }
  function cancel(leaving = false) {
    const body = operation();
    if (!identity || !body || data.status === "playing") return;
    return perform(
      "cancel",
      async () => {
        await tournamentOperation(id, "queue", "DELETE", body);
        if (valid(body.controllerId)) {
          controller.forget(key);
          clearTournamentQueue(id, identity, legacy());
        }
      },
      leaving,
    );
  }
  function claim(takeover: boolean, automatic = false) {
    const { operationId, controllerVersion } = data;
    if (
      !identity ||
      !operationId ||
      (!takeover && (!owns(data) || !["matched", "playing"].includes(data.status)))
    )
      return;
    return perform(takeover ? "controller" : "room", async (current) => {
      const saved = readTournamentQueue(id, identity, legacy());
      const tab = takeover && !automatic ? controller.rotate() : current;
      const { participation: next, token } = await claimTournamentController(id, {
        operationId,
        controllerId: tab,
        takeover,
        expectedControllerVersion: controllerVersion,
      });
      if (
        !(await sessionReady()) ||
        !valid(tab) ||
        next.controller !== "self" ||
        next.operationId !== operationId
      )
        return;
      const assigned =
        next.roomId && next.instanceId && ["matched", "playing"].includes(next.status);
      if (!takeover && (!owns(data) || next.controllerVersion !== controllerVersion || !assigned))
        return;
      const entered = saved?.operationId === operationId ? saved.hasEnteredRoom : undefined;
      const credential = {
        operationId,
        token,
        controllerVersion: next.controllerVersion,
        hasEnteredRoom:
          takeover && !entered
            ? ["waiting", "matched"].includes(next.status)
              ? false
              : undefined
            : entered,
      };
      saveTournamentQueue(id, identity, credential);
      controller.remember(key, operationId, next.controllerVersion);
      if (takeover) {
        await controller.acquire(key, !automatic);
        if (!valid(tab)) return;
        controller.announce(key);
        warning = undefined;
        data = next;
      }
      if (assigned && next.roomId) {
        // T21 までは全体読み込みで制御タブの ID が変わり、React が大会へ戻すため大会ルームの記録は残しません。
        if (!saveRoomMembershipToken(next.roomId, token))
          throw new Error(
            "ルームの参加資格を保存できません。ブラウザの保存領域を確認してください。",
          );
        saveTournamentQueue(id, identity, { ...credential, hasEnteredRoom: true });
        moving = true;
        window.location.assign("/rooms/" + next.roomId + "?invite=" + next.instanceId);
      }
    });
  }
  return {
    start,
    refresh,
    confirm,
    queue,
    cancel,
    claim,
    get detail() {
      return detail;
    },
    get data() {
      return data;
    },
    get ready() {
      return ready;
    },
    get pending() {
      return pending;
    },
    get loading() {
      return !!identity && !ready;
    },
    get error() {
      return error;
    },
    get message() {
      return (
        message ??
        (warning && warning === data.operationId && data.status === "waiting"
          ? "待機を継続できませんでした。状態を再確認してください。"
          : undefined)
      );
    },
    get expired() {
      return expired;
    },
    get owned() {
      return ready && owned;
    },
    get room() {
      return ready && room;
    },
    get dialog() {
      return dialog;
    },
    open() {
      dialog = true;
    },
    close() {
      if (!pending) dialog = false;
    },
    ended() {
      message = "大会のエントリー受付は終了しました。";
    },
  };
}
