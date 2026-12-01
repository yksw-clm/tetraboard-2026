import { Database } from "bun:sqlite";
import { afterAll, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import {
  playerTournamentWinsCountSql,
  playerTournamentWinsHistorySql,
} from "../src/adapters/tournament/playerTournamentWinsSql";

const db = new Database(":memory:");
afterAll(() => db.close());
const migrations = new URL("../migrations/", import.meta.url);
for (const file of readdirSync(migrations)
  .filter((name) => name.endsWith(".sql"))
  .sort())
  db.exec(readFileSync(new URL(file, migrations), "utf8"));

test.each([
  { sql: playerTournamentWinsCountSql, bindings: ["account"] },
  { sql: playerTournamentWinsHistorySql(false), bindings: ["account"] },
  { sql: playerTournamentWinsHistorySql(true), bindings: ["account", 21] },
])("大会優勝の件数・先頭・続きは本人の有効エントリーから照会する %#", ({ sql, bindings }) => {
  const searches = db
    .query<{ detail: string }, (string | number)[]>(`EXPLAIN QUERY PLAN ${sql}`)
    .all(...bindings)
    .map(({ detail }) => detail)
    .filter((detail) => /^(SEARCH|SCAN)/.test(detail));
  expect(searches).toEqual([
    expect.stringContaining(
      "SEARCH e USING INDEX tournament_entries_active_account (account_id=?)",
    ),
    expect.stringMatching(/^SEARCH s USING INDEX .*\(entry_id=\?\)/),
    expect.stringMatching(/^SEARCH t USING INDEX .*\(key=\?\)/),
  ]);
});
