import { expect, test } from "bun:test";
import {
  dueReconciliationLimit,
  hourMs,
  receivePaymentWebhook,
  reconcileAllPayments,
  reconcileDuePayments,
  reconcileSubscription,
  type PaymentProcessor,
  type PaymentStore,
  type SubscriptionProgress,
  type StripeSubscription,
  type SubscriptionSnapshot,
  type WebhookReceipt,
} from "../src";

function memoryPaymentStore() {
  let requested = 0;
  let reconciled = 0;
  let attempts = 0;
  let retryAt = 0;
  let leased = false;
  let progress: SubscriptionProgress | null = null;
  const receipts = new Set<string>();
  const snapshots: SubscriptionSnapshot[] = [];
  const store: PaymentStore = {
    async recordWebhook(event: WebhookReceipt) {
      if (receipts.has(event.eventId)) return false;
      receipts.add(event.eventId);
      if (event.subscriptionId) requested++;
      return true;
    },
    async requestReconciliation() {
      requested = Math.max(requested, reconciled + 1);
      return true;
    },
    async claimSubscription() {
      if (leased) return null;
      leased = true;
      return {
        token: "lease",
        generation: requested,
        attempts,
        progress: progress && structuredClone(progress),
      };
    },
    async findPaymentAccount() {
      return { id: "player", deleted: false };
    },
    async scanPaymentAccounts() {
      return { account: null, nextAfter: null };
    },
    async restrictSubscription(_id, lease) {
      return requested === lease.generation;
    },
    async releaseSupersededSubscription(_id, lease, now) {
      if (requested === lease.generation) return false;
      retryAt = now;
      progress = null;
      leased = false;
      return true;
    },
    async saveSubscription(_id, lease, snapshot) {
      if (requested !== lease.generation) return null;
      progress = null;
      reconciled = lease.generation;
      leased = false;
      attempts = 0;
      snapshots.push(snapshot);
      return {
        pending: requested > reconciled,
        matchState: snapshot.matchState,
        accountId: snapshot.accountId,
        open: true,
        openMatchedCount: 1,
      };
    },
    async checkpointSubscription(_id, lease, state) {
      if (requested !== lease.generation) return false;
      progress = structuredClone(state);
      leased = false;
      return true;
    },
    async *listKnownSubscriptionIds() {},
    async failSubscription(_id, lease, _reason, _now, next) {
      if (requested !== lease.generation) return false;
      leased = false;
      attempts++;
      retryAt = next;
      return true;
    },
    async listDueSubscriptions(now) {
      return requested > reconciled && retryAt <= now ? ["sub"] : [];
    },
  };
  return { store, snapshots, nextAttemptAt: () => retryAt };
}

const event = {
  id: "one",
  type: "customer.subscription.updated",
  data: { object: { id: "sub", status: "unpaid" } },
};
const active: StripeSubscription = {
  hasPrice: true,
  supporterPriceId: "price",
  stripeCustomerId: "customer",
  correlator: "v1_" + "a".repeat(43),
  status: "active",
  cancelAtPeriodEnd: false,
  currentPeriodEndMs: 1000,
  endedAtMs: null,
};

function invoicePage(startMs: number, endMs: number) {
  return {
    items: [
      {
        id: "invoice",
        subscriptionId: "sub",
        status: "paid",
        amountPaid: 480,
        paidAt: 1,
        billingReason: "subscription_cycle",
        linesAfter: null,
        lines: [
          {
            amount: 480,
            priceId: "price",
            subscriptionItem: { subscriptionId: "sub", proration: false },
            startMs,
            endMs,
          },
        ],
      },
    ],
    nextAfter: null,
  };
}

const emptyPages = {
  async listInvoiceLines() {
    return { items: [], nextAfter: null };
  },
  async *listSubscriptionIds() {},
} satisfies Pick<PaymentProcessor, "listInvoiceLines" | "listSubscriptionIds">;

test("新しい受付の世代を取り直し、同じイベントは世代を増やさない", async () => {
  const { store, snapshots } = memoryPaymentStore();
  expect(await receivePaymentWebhook(store, event, 10)).toBe("sub");
  expect(await receivePaymentWebhook(store, event, 11)).toBeNull();
  let reads = 0;
  const processor = {
    async readSubscription() {
      if (++reads === 1) await receivePaymentWebhook(store, { ...event, id: "two" }, 12);
      return { ...active, cancelAtPeriodEnd: reads > 1 };
    },
    ...emptyPages,
    async listPaidInvoices() {
      return invoicePage(100, 200);
    },
  };
  expect((await reconcileSubscription({ store, processor, now: () => 20 }, "sub")).failed).toBe(
    false,
  );
  expect(reads).toBe(2);
  expect(snapshots.map(({ status, memberUntilMs }) => [status, memberUntilMs])).toEqual([
    ["active", 200],
  ]);
});

test("再試行の指数バックオフは1時間までで、成功すると支払い済み期限が延びる", async () => {
  const { store, snapshots, nextAttemptAt } = memoryPaymentStore();
  let now = 100;
  let endMs = 200;
  let online = true;
  const reconciliation = {
    store,
    now: () => now,
    processor: {
      async readSubscription() {
        if (!online) throw new Error("Unavailable");
        return active;
      },
      ...emptyPages,
      async listPaidInvoices() {
        return invoicePage(10, endMs);
      },
    },
  };
  const runDue = async () =>
    reconcileDuePayments(
      reconciliation,
      await store.listDueSubscriptions(now, dueReconciliationLimit),
    );
  await receivePaymentWebhook(store, event, now);
  await reconcileSubscription(reconciliation, "sub");
  online = false;
  await receivePaymentWebhook(store, { ...event, id: "two" }, now);
  for (const delay of [60_000, 120_000, 240_000, 480_000, 960_000, 1_920_000, hourMs, hourMs]) {
    expect((await runDue()).failed).toBe(1);
    expect(nextAttemptAt()).toBe(now + delay);
    now = nextAttemptAt() - 1;
    expect((await runDue()).scanned).toBe(0);
    now++;
  }
  online = true;
  endMs = 400;
  expect((await runDue()).reconciled).toBe(1);
  expect(snapshots.map((snapshot) => snapshot.memberUntilMs)).toEqual([
    200 + 24 * hourMs,
    400 + 24 * hourMs,
  ]);
});

test.each([
  { limit: 1, nextCursor: { phase: "stripe", after: "first" }, limitReached: 1 },
  { limit: 2, nextCursor: { phase: "known", after: null }, limitReached: 0 },
])(
  "全件照合は上限が $limit 件のとき一覧の続きと照合結果を返す",
  async ({ limit, nextCursor, limitReached }) => {
    const { store } = memoryPaymentStore();
    const result = await reconcileAllPayments(
      {
        store,
        now: () => 10,
        processor: {
          async readSubscription() {
            return { ...active, correlator: null };
          },
          ...emptyPages,
          async listPaidInvoices() {
            return { items: [], nextAfter: null };
          },
          async *listSubscriptionIds(after) {
            expect(after).toBe("before_first");
            yield "first";
            yield "second";
          },
        },
      },
      { phase: "stripe", after: "before_first" },
      limit,
    );
    expect(result).toMatchObject({
      scanned: limit,
      reconciled: limit,
      unmatched: limit,
      limitReached,
      nextCursor,
    });
  },
);
