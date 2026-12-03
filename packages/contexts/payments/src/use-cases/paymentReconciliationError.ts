export type PaymentReconciliationErrorKind = "missing" | "auth" | "other";

export class PaymentReconciliationError extends Error {
  constructor(readonly kind: PaymentReconciliationErrorKind) {
    super("Payment read failed");
  }
}
