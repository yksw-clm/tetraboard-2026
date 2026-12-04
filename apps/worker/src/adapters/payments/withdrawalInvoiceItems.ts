import { stripeObjectId, type ReconciliationBudget } from "@tetraboard/context-payments";
import type Stripe from "stripe";
import { budgetedStripeRequest } from "./stripe";
import { nextPageAfter, stripeModeResource, stripePage } from "./stripeReads";
import type { WithdrawalStore } from "./withdrawalStore";

export async function pendingInvoiceItemIssue(
  store: WithdrawalStore,
  contract: { customer: string; price: string; subscription: Stripe.Subscription },
  invoiceCursor: string | null,
  budget: ReconciliationBudget,
) {
  if (invoiceCursor) return;
  let after: string | null = null;
  const { connection } = store;
  for (;;) {
    const page = await budgetedStripeRequest(
      budget,
      (options) =>
        connection.stripe.invoiceItems.list(
          {
            customer: contract.customer,
            pending: true,
            limit: 100,
            starting_after: after ?? undefined,
          },
          options,
        ),
      stripePage(
        (item) =>
          stripeModeResource(item) &&
          item.object === "invoiceitem" &&
          item.invoice === null &&
          Number.isSafeInteger(item.amount) &&
          stripeObjectId(item.customer) === contract.customer &&
          item.livemode === connection.livemode,
      ),
    );
    if (
      page.data.some((item) => {
        const subscription = stripeObjectId(item.parent?.subscription_details?.subscription);
        return (
          item.amount !== 0 &&
          (subscription === contract.subscription.id ||
            (!subscription &&
              stripeObjectId(item.pricing?.price_details?.price) === contract.price))
        );
      })
    )
      return "pending_invoice_item";
    const next = nextPageAfter(page);
    if (!next) return;
    if (next === after) throw new Error("Invalid pending invoice item pagination");
    after = next;
  }
}
