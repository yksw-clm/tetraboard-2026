import { expect } from "vitest";
import {
  adminAccount,
  customerId,
  invoice,
  line,
  list,
  priceId,
  webRequest,
} from "./paymentFixtures";
import { contractId } from "./withdrawalFixtures";

export const itemId = "ii_unbound_item";
export const firstInvoice = "in_first_destination";
export const nextInvoice = "in_next_destination";
export const item = (id: string, destination: string | null) => ({
  id,
  object: "invoiceitem",
  amount: 480,
  customer: customerId,
  livemode: false,
  parent: null,
  pricing: { type: "price_details", price_details: { price: priceId } },
  invoice: destination,
});

export function destination(id: string, itemIdInInvoice: string | null, terminal = false) {
  return {
    ...invoice(id, []),
    customer: customerId,
    parent: null,
    currency: "jpy",
    status: terminal ? "void" : "open",
    auto_advance: !terminal,
    amount_paid: 0,
    lines: list(
      itemIdInInvoice
        ? [
            {
              ...line(contractId, 1, 10),
              parent: {
                type: "invoice_item_details",
                invoice_item_details: {
                  invoice_item: itemIdInInvoice,
                  subscription: null,
                  proration: false,
                },
              },
            },
          ]
        : [],
    ),
  };
}

export async function cases(accountId: string) {
  const admin = await adminAccount();
  const send = (suffix: string, body: object) =>
    webRequest(
      "/api/admin/payments/withdrawals" + suffix,
      {
        method: "POST",
        headers: admin.headers,
        body: JSON.stringify(body),
      },
      admin.adminEnv,
    );
  return {
    read: async () =>
      (await send("", { accountId }).response).json<{
        requestedAtMs: number;
        generation: number;
        items: { issue: string; targetId: string; evidence: Record<string, unknown> }[];
      }>(),
    async refresh() {
      const { requestedAtMs, generation } = await this.read();
      const result = send("/reconcile", { accountId, requestedAtMs, generation, confirm: true });
      expect((await result.response).status).toBe(202);
      await result.settled();
    },
  };
}
