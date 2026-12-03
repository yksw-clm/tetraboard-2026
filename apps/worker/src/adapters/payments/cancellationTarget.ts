import { reconciledCheckoutPrice } from "./subscriptionPrice";
import { readPaymentOwner } from "./supporterAccess";
import { localContract, type CancellationScope } from "./supporterContracts";

export type CancellationTarget = {
  subscriptionId: string;
  customerId: string;
  correlator: string;
  priceId: string;
};

const openContract =
  "ended_at_ms IS NULL AND (status IS NULL OR status NOT IN ('canceled','incomplete_expired'))";

export function cancellationTargetSql(
  account: string,
  customer: string,
  subscription: string,
  price: string,
) {
  return `EXISTS(SELECT 1 FROM payment_subscriptions s WHERE s.subscription_id=${subscription}
    AND s.account_id=${account} AND s.stripe_customer_id=${customer} AND s.match_state='matched'
    AND s.status IS NOT NULL AND s.management_conflict_at_ms IS NULL AND ${openContract}
    AND (s.reconciled_price_id IS NULL OR s.reconciled_price_id=${price}
      OR EXISTS(SELECT 1 FROM payment_checkout_sessions cs
        JOIN payment_stripe_accounts b ON b.id=1 AND cs.stripe_account_id=b.account_id AND cs.livemode=b.livemode
        WHERE cs.subscription_id=s.subscription_id AND cs.verified=1 AND cs.status='complete' AND cs.price_id=${price}))
    AND NOT EXISTS(SELECT 1 FROM payment_checkout_sessions cs
        JOIN payment_stripe_accounts b ON b.id=1 AND cs.stripe_account_id=b.account_id AND cs.livemode=b.livemode
        WHERE cs.subscription_id=s.subscription_id AND cs.verified=1 AND cs.status='complete'
          AND cs.price_id IS NOT NULL AND cs.price_id<>${price}))
    AND NOT EXISTS(SELECT 1 FROM payment_subscriptions s WHERE s.subscription_id<>${subscription}
      AND (s.account_id=${account} OR s.stripe_customer_id=${customer})
      AND s.match_state IS NOT 'missing' AND ${openContract})`;
}

export async function localCancellationTarget(
  connection: CancellationScope,
  accountId: string,
  verifiedPrice?: string,
) {
  const local = await localContract(connection, accountId);
  if (!local || local === "review") return null;
  const owner = await readPaymentOwner(
    connection.db,
    accountId,
    connection.config.correlationSecret,
  );
  if (!owner.valid || !owner.customerId || owner.customerId !== local.stripe_customer_id)
    return null;

  const priceId =
    (await reconciledCheckoutPrice(
      connection.db,
      connection.accountId,
      connection.livemode,
      local.subscription_id,
    )) ?? connection.config.priceId;
  if (verifiedPrice && verifiedPrice !== priceId) return null;
  return {
    local,
    target: {
      subscriptionId: local.subscription_id,
      customerId: owner.customerId,
      correlator: owner.correlator,
      priceId,
    },
  };
}

export async function localCancellationTargetIsCurrent(
  connection: CancellationScope,
  account: string,
  target: CancellationTarget,
) {
  return Boolean(
    await connection.db
      .prepare(`SELECT 1 WHERE ${cancellationTargetSql("?1", "?2", "?3", "?4")}`)
      .bind(account, target.customerId, target.subscriptionId, target.priceId)
      .first(),
  );
}
