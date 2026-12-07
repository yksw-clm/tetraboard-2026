import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";

test("0071は旧行を補完せず、切り戻したWorkerのゲスト昇格SQLで記録を引き継ぐ", () => {
  using db = new Database(":memory:");
  db.exec("PRAGMA foreign_keys=ON");
  const migrations = new URL("../migrations/", import.meta.url);
  const filename = "0071_account_last_login.sql";
  const sql = (file: string) => readFileSync(new URL(file, migrations), "utf8");
  for (const file of readdirSync(migrations)
    .filter((name) => name.endsWith(".sql"))
    .sort()) {
    if (file >= filename) break;
    if (file === "0069_oauth_write_boundary.sql") {
      db.exec(`INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt)
        VALUES('legacy','登録者','legacy@example.test',1,'2026-11-26T08:15:30.458Z','2026-11-30T10:00:00.000Z'),
        ('temporary','','temporary@example.test',1,1,2);
        INSERT INTO account(id,userId,providerId,accountId,createdAt,updatedAt)
        VALUES('credential','legacy','google','subject',1,2),
        ('temporary-credential','temporary','discord','temporary-subject',1,2);
        INSERT INTO session(id,userId,token,createdAt,updatedAt,expiresAt)
        VALUES('session','legacy','token',1,2,3),
        ('temporary-session','temporary','temporary-token',1,2,3);
        INSERT INTO legal_consents(account_id,version,accepted_at_ms)
        VALUES('legacy','2026-11-26',1795680930458);`);
    }
    db.exec(sql(file));
  }
  const oldSelect = db.query(`SELECT u.createdAt,a.accountId,s.id,l.version,l.accepted_at_ms
    FROM user u JOIN account a ON a.userId=u.id JOIN session s ON s.userId=u.id
    JOIN legal_consents l ON l.account_id=u.id WHERE u.id='legacy'`);
  const before = oldSelect.get();
  expect(before).not.toBeNull();
  db.exec(sql(filename));
  expect(oldSelect.get()).toEqual(before);
  expect(db.query("SELECT id,last_login_at_ms FROM account ORDER BY id").all()).toEqual([
    { id: "credential", last_login_at_ms: null },
    { id: "temporary-credential", last_login_at_ms: null },
  ]);
  db.exec(`INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt,isAnonymous)
    VALUES('guest','ゲスト','guest@example.test',0,'2026-12-02T01:00:00.000Z','2026-12-02T01:00:00.000Z',1);
    UPDATE account SET last_login_at_ms=1234 WHERE id='temporary-credential';`);
  db.transaction(() => {
    db.query("UPDATE account SET userId=? WHERE userId=?").run("guest", "temporary");
    db.query("UPDATE session SET userId=? WHERE userId=?").run("guest", "temporary");
    db.query("DELETE FROM user WHERE id=?").run("temporary");
  })();
  expect(
    db
      .query(
        "SELECT u.id,a.last_login_at_ms FROM user u JOIN account a ON a.userId=u.id WHERE u.id='guest'",
      )
      .get(),
  ).toEqual({ id: "guest", last_login_at_ms: 1234 });
  expect(db.query("SELECT userId FROM session WHERE id='temporary-session'").get()).toEqual({
    userId: "guest",
  });
  expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
});
