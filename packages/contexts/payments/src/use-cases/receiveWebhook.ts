import { webhookSubscriptionId, type WebhookReceipt } from "../domain/webhook";
import type { PaymentStore } from "./ports";

export async function receivePaymentWebhook(
  store: Pick<PaymentStore, "recordWebhook">,
  event: { id: string; type: string; data: { object: unknown } },
  nowMs: number,
): Promise<string | null> {
  const receipt: WebhookReceipt = {
    eventId: event.id,
    eventType: event.type,
    subscriptionId: webhookSubscriptionId(event.type, event.data.object),
    receivedAtMs: nowMs,
  };
  return (await store.recordWebhook(receipt)) ? receipt.subscriptionId : null;
}
