export type WebhookReceipt = {
  eventId: string;
  eventType: string;
  subscriptionId: string | null;
  receivedAtMs: number;
};

export function stripeObjectId(value: unknown): string | null {
  const id = value && typeof value === "object" && "id" in value ? value.id : value;
  return typeof id === "string" && id.length > 0 ? id : null;
}

function field(value: unknown, key: string): unknown {
  if (value !== null && typeof value === "object" && key in value)
    return (value as Record<string, unknown>)[key];
  return undefined;
}

export function webhookSubscriptionId(type: string, object: unknown): string | null {
  switch (type) {
    case "checkout.session.completed":
      return stripeObjectId(field(object, "subscription"));
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
      return stripeObjectId(field(object, "id"));
    case "invoice.paid":
    case "invoice.payment_failed":
    case "invoice.payment_action_required": {
      const parent = field(object, "parent");
      const parentType = field(parent, "type");
      if (parentType !== undefined && parentType !== "subscription_details") return null;
      return stripeObjectId(field(field(parent, "subscription_details"), "subscription"));
    }
    default:
      return null;
  }
}
