import type { PaymentAccount } from "@tetraboard/context-payments";
import { createPaymentCorrelator } from "./correlator";

export class D1PaymentAccounts {
  private candidates?: Promise<Map<string, string>>;
  private readonly correlate: ReturnType<typeof createPaymentCorrelator>;

  constructor(
    private readonly db: D1Database,
    secret: string,
  ) {
    this.correlate = createPaymentCorrelator(secret);
  }

  async find(correlator: string): Promise<PaymentAccount | null> {
    const existing = await this.db
      .prepare("SELECT account_id FROM payment_accounts WHERE correlator=?")
      .bind(correlator)
      .first<string>("account_id");
    const id = existing ?? (await (this.candidates ??= this.readCandidates())).get(correlator);
    if (!id) return null;
    return this.db
      .prepare(`SELECT ?1 AS id, EXISTS(SELECT 1 FROM deleted_accounts WHERE id=?1) AS deleted
        WHERE EXISTS(SELECT 1 FROM deleted_accounts WHERE id=?1)
           OR EXISTS(SELECT 1 FROM user WHERE id=?1 AND COALESCE(isAnonymous, 0)=0)`)
      .bind(id)
      .first<{ id: string; deleted: number }>()
      .then((row) => row && { id: row.id, deleted: Boolean(row.deleted) });
  }

  private async readCandidates(): Promise<Map<string, string>> {
    const candidates = new Map<string, string>();
    const pageSize = 500;
    let after = "";
    for (;;) {
      const { results } = await this.db
        .prepare(`SELECT id FROM user WHERE id>?1 AND COALESCE(isAnonymous, 0)=0
          UNION SELECT id FROM deleted_accounts WHERE id>?1
          ORDER BY id LIMIT ?2`)
        .bind(after, pageSize)
        .all<{ id: string }>();
      await Promise.all(
        results.map(async ({ id }) => candidates.set(await this.correlate(id), id)),
      );
      if (results.length < pageSize) return candidates;
      after = results[pageSize - 1].id;
    }
  }
}
