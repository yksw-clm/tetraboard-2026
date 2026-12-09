export const subscriptionReconciliationBudgetMs = 20_000;

export type ReconciliationBudget = { remainingMs: () => number };

export class ReconciliationBudgetExceeded extends Error {}

export function requireReconciliationBudget(budget: ReconciliationBudget) {
  const remaining = budget.remainingMs();
  if (remaining <= 0) throw new ReconciliationBudgetExceeded();
  return remaining;
}
