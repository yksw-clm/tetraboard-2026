import { untrack } from "svelte";
import { matchmakingQueues, type RatedMatchmakingGame } from "@tetraboard/protocol";
import { createUuid } from "../createUuid.ts";
import { queueDocumentController as controller } from "../QueueDocumentController.ts";
import { session, latestSessionCheck } from "../session.svelte.ts";
import { canStoreRoomMembership, saveRoomMembershipToken } from "../roomMembership.ts";
import {
  readMatchmaking,
  matchmakingOperation,
  type ObservedMatchmaking,
} from "./matchmakingApi.ts";
import {
  matchmakingScope,
  readMatchmakingQueue,
  saveMatchmakingQueue,
  clearMatchmakingQueue,
} from "./matchmakingStorage.ts";

type ObservedState = ObservedMatchmaking & { receivedAtMs: number };

export function matchmaking(game: RatedMatchmakingGame) {
  let controllerId = $state(controller.getIdentity());
  $effect(() =>
    controller.subscribe(() => {
      controllerId = controller.getIdentity();
    }),
  );
  const user = $derived(session.current.status === "signed-in" ? session.current.user : null);
  const identity = $derived(user?.isGuest ? undefined : user?.profileId);
  const legacyIdentity = $derived(game === "four-reversi" ? user?.profileId : undefined);
  const available = $derived(
    session.current.status !== "loading" && session.current.status !== "error",
  );
  const queue = $derived(createQueue(game, identity, legacyIdentity, controllerId, available));
  $effect(() => {
    const current = queue;
    return untrack(() => current.start());
  });
  const assignment = $derived.by(() => {
    const { data, owned } = queue;
    if (owned && !data.previousMatch && data.assignment)
      return data.status + ":" + data.assignment.matchId;
  });
  $effect(() => {
    const current = queue;
    if (assignment) untrack(() => void current.enter());
  });
  return () => queue;
}

// 本人や制御タブが変わるたびに作り直し、古い照会と操作の結果を破棄します。
function createQueue(
  game: RatedMatchmakingGame,
  identity: string | undefined,
  legacyIdentity: string | undefined,
  controllerId: string,
  available: boolean,
) {
  const scope = matchmakingScope(identity ?? legacyIdentity ?? "visitor", game);
  let data = $state.raw<ObservedState>({ status: "idle", serverNowMs: 0, receivedAtMs: 0 });
  let error = $state<string | null>(null);
  let pending = $state(false);
  let verified = $state(false);
  let disposed = false,
    moving = false,
    busy = false,
    heartbeat = false,
    reading = false,
    sequence = 0;
  let joinOperationId: string | null = null;
  function valid() {
    return available && !disposed && controller.getIdentity() === controllerId;
  }
  async function confirmed() {
    const current = session.current;
    const check = latestSessionCheck();
    if (check?.pending && !(await check.promise)) return false;
    return valid() && current === session.current;
  }
  function accept(next: ObservedMatchmaking, fromAction = false) {
    if (!valid()) return;
    const ended = !fromAction && next.status === "idle" && data.status !== "idle";
    data = { ...next, receivedAtMs: performance.now() };
    verified = true;
    pending = false;
    if (ended) error = "待機が終了しました。参加する場合は、もう一度対戦相手を探してください。";
    else if (fromAction || next.status !== "idle" || !error?.startsWith("待機が終了")) error = null;
    if (next.status === "idle") {
      joinOperationId = null;
      if (identity) clearMatchmakingQueue(identity, game);
      controller.forget(scope);
      return;
    }
    if (next.controllerId === controllerId && next.operationId && next.version) {
      const { operationId, version } = next;
      if (!next.legacy && identity)
        saveMatchmakingQueue(identity, { operationId, controllerId, version }, game);
      controller.remember(scope, operationId, version);
    }
  }
  async function refresh() {
    if (busy || reading || !valid()) return;
    reading = true;
    const request = ++sequence;
    try {
      let data = await readMatchmaking(game, controllerId);
      if (!valid() || request !== sequence) return;
      const legacyLocal = legacyIdentity ? readMatchmakingQueue(legacyIdentity, game, true) : null;
      if (data.status === "idle" && legacyLocal) {
        const legacy = await readMatchmaking(game, controllerId, undefined, true);
        if (!valid() || request !== sequence) return;
        if (
          legacy.operationId === legacyLocal.operationId &&
          (legacy.status === "matched" || legacy.status === "playing")
        )
          data = legacy;
        else if (legacy.status === "idle" && legacyIdentity)
          clearMatchmakingQueue(legacyIdentity, game, true);
      }
      const local = data.legacy
        ? legacyLocal
        : identity
          ? readMatchmakingQueue(identity, game)
          : null;
      if (
        data.status !== "idle" &&
        !data.previousMatch &&
        data.controllerId !== controllerId &&
        local?.operationId === data.operationId &&
        controller.isReload() &&
        (await controller.acquire(scope))
      ) {
        if (!valid() || request !== sequence) return;
        data = await matchmakingOperation(
          game,
          "takeover",
          {
            operationId: data.operationId!,
            controllerId,
            version: data.version!,
          },
          undefined,
          data.legacy,
        );
        if (!valid() || request !== sequence) return;

        accept(data);
        controller.announce(scope);
        return;
      }
      accept(data);
    } catch (e) {
      if (valid() && request === sequence) {
        verified = false;
        pending = false;
        error = e instanceof Error ? e.message : "待機情報を取得できません。";
      }
    } finally {
      reading = false;
    }
  }
  function owns(current: ObservedState) {
    return (
      current.controllerId === controllerId &&
      controller.version(scope, current.operationId) === current.version
    );
  }
  async function perform(
    action: "join" | "heartbeat" | "cancel" | "takeover",
    onJoinSent?: () => void,
  ) {
    const current = data;
    const actor = current.legacy && action === "takeover" ? legacyIdentity : identity;
    if (!actor || !valid() || busy) return;
    const operationId = action === "join" ? (joinOperationId ?? createUuid()) : current.operationId;
    if (!operationId) return;
    if ((action === "heartbeat" || action === "cancel") && !owns(current)) return;
    if (action === "heartbeat") {
      if (heartbeat) return;
      heartbeat = true;
      const request = sequence;
      const waiting = () => valid() && request === sequence && data.status === "waiting";
      try {
        const result = await matchmakingOperation(game, action, {
          operationId,
          controllerId,
          version: current.version!,
        });
        if (waiting()) accept(result);
      } catch (e) {
        if (waiting()) error = e instanceof Error ? e.message : "待機の継続を確認できません。";
      } finally {
        heartbeat = false;
      }
      return;
    }
    busy = true;
    ++sequence;
    pending = true;
    error = null;
    try {
      if (!(await confirmed())) return;
      if (action === "join") {
        if (!canStoreRoomMembership())
          throw Error("参加資格を保存できません。ブラウザの保存領域を確認してください。");
        saveMatchmakingQueue(actor, { operationId, controllerId, version: 1 }, game);
        joinOperationId = operationId;
      }
      if (action === "join" || action === "takeover") await controller.acquire(scope, true);
      if (!valid()) return;
      const request = matchmakingOperation(
        game,
        action,
        {
          operationId,
          controllerId,
          ...(action === "cancel" || action === "takeover" ? { version: current.version! } : {}),
        },
        undefined,
        current.legacy,
      );
      if (action === "join") onJoinSent?.();
      const result = await request;
      if (!valid()) return;
      accept(result, true);
      if (action === "join" || action === "takeover") controller.announce(scope);
    } catch (e) {
      if (valid()) error = e instanceof Error ? e.message : "マッチングを処理できません。";
    } finally {
      busy = false;
      pending = false;
    }
  }
  async function enter() {
    const current = data;
    const actor = current.legacy ? legacyIdentity : identity;
    if (
      !actor ||
      !valid() ||
      busy ||
      moving ||
      current.previousMatch ||
      !current.assignment ||
      !owns(current)
    )
      return;
    busy = true;
    ++sequence;
    pending = true;
    error = null;
    try {
      if (!(await confirmed())) return;
      const latest = await readMatchmaking(game, controllerId, undefined, current.legacy);
      if (valid() && latest.previousMatch) {
        accept(latest);
        return;
      }
      if (
        !valid() ||
        !latest.assignment ||
        latest.operationId !== current.operationId ||
        latest.controllerId !== controllerId ||
        latest.version !== current.version
      )
        return;
      const a = latest.assignment;
      // React への遷移で制御タブの ID が変わるため、T21 まではマッチングで入ったルームの記録を書きません。
      if (!saveRoomMembershipToken(a.roomId, a.membership.token))
        throw Error("ルームの参加資格を保存できません。");
      moving = true;

      window.location.replace(`/rooms/${a.roomId}?invite=${a.instanceId}`);
    } catch (e) {
      if (valid()) error = e instanceof Error ? e.message : "入室できません。";
    } finally {
      busy = false;
      if (!moving) pending = false;
    }
  }
  function join(onSent?: () => void) {
    if (
      !identity ||
      !valid() ||
      busy ||
      !verified ||
      data.previousMatch ||
      data.status !== "idle" ||
      !data.enabled
    )
      return false;
    void perform("join", onSent);
    return true;
  }
  function start() {
    void refresh();
    const poll = window.setInterval(() => void refresh(), 3000);
    const beat = window.setInterval(() => {
      if (data.status === "waiting") void perform("heartbeat");
    }, matchmakingQueues[game].heartbeatMs);
    return () => {
      disposed = true;
      window.clearInterval(poll);
      window.clearInterval(beat);
      if (!moving) controller.release(scope);
    };
  }
  return {
    start,
    identity,
    get data() {
      return data;
    },
    get error() {
      return error;
    },
    get verified() {
      return verified;
    },
    get pending() {
      return pending;
    },
    get owned() {
      return owns(data);
    },
    join,
    refresh,
    enter,
    cancel: () => perform("cancel"),
    takeover: () => perform("takeover"),
  };
}
