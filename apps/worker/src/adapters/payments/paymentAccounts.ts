import type { PaymentAccount } from "@tetraboard/context-payments";
import { createPaymentCorrelator } from "./correlator";

type AccountRow = { id: string; deleted: number };

function paymentAccount(row: AccountRow): PaymentAccount {
  return { id: row.id, deleted: Boolean(row.deleted) };
}

export class D1PaymentAccounts {
  private readonly correlate: ReturnType<typeof createPaymentCorrelator>;

  constructor(
    private readonly db: D1Database,
    secret: string,
  ) {
    this.correlate = createPaymentCorrelator(secret);
  }

  async find(correlator: string): Promise<PaymentAccount | null> {
    const row = await this.db
      .prepare(`SELECT account_id AS id, EXISTS(SELECT 1 FROM deleted_accounts d WHERE d.id=p.account_id) AS deleted
        FROM payment_accounts p WHERE correlator=?
        AND (EXISTS(SELECT 1 FROM deleted_accounts d WHERE d.id=p.account_id)
          OR EXISTS(SELECT 1 FROM user u WHERE u.id=p.account_id AND COALESCE(u.isAnonymous, 0)=0))`)
      .bind(correlator)
      .first<AccountRow>();
    return row && paymentAccount(row);
  }

  async scan(correlator: string, after: string | null, limit: number) {
    const { results } = await this.db
      .prepare(`SELECT id, EXISTS(SELECT 1 FROM deleted_accounts d WHERE d.id=candidate.id) AS deleted
        FROM (
          SELECT id FROM user WHERE id>?1 AND COALESCE(isAnonymous, 0)=0
          UNION SELECT id FROM deleted_accounts WHERE id>?1
          ORDER BY id LIMIT ?2
        ) candidate`)
      .bind(after ?? "", limit)
      .all<AccountRow>();
    const matches = await Promise.all(
      results.map(async (row) => (await this.correlate(row.id)) === correlator),
    );
    const match = matches.indexOf(true);
    return {
      account: match === -1 ? null : paymentAccount(results[match]),
      nextAfter: results.length === limit ? results[limit - 1].id : null,
    };
  }
}
