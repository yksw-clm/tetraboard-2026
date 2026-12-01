import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";

test("0072は作成日時やrowidを書き換えず、既存のゲストと登録者に索引を追加する", () => {
  using db = new Database(":memory:");
  db.exec("PRAGMA foreign_keys=ON");
  const migrations = new URL("../migrations/", import.meta.url);
  const filename = "0072_admin_users_created_at_index.sql";
  const sql = (file: string) => readFileSync(new URL(file, migrations), "utf8");
  for (const file of readdirSync(migrations)
    .filter((file) => file.endsWith(".sql") && file < filename)
    .sort()) {
    if (file === "0069_oauth_write_boundary.sql") {
      db.exec(`INSERT INTO user (id,name,email,emailVerified,createdAt,updatedAt,isAnonymous)
        VALUES ('legacy','登録者','legacy@example.test',0,'2026-10-02T15:38:11.458Z',1,NULL),
          ('guest','ゲスト','guest@example.test',0,'2026-10-03T00:38:11.458+09:00',2,1),
          ('older','旧ゲスト','older@example.test',0,1,2,1);
        INSERT INTO account (id,userId,providerId,accountId,createdAt,updatedAt)
        VALUES ('credential','legacy','google','subject',1,2);`);
    }
    db.exec(sql(file));
  }
  const users = db.query("SELECT rowid, * FROM user ORDER BY rowid");
  const accounts = db.query("SELECT rowid, * FROM account");
  const beforeUsers = users.all();
  const beforeAccounts = accounts.all();
  db.exec(sql(filename));
  expect(beforeUsers).toHaveLength(3);
  expect(beforeAccounts).toHaveLength(1);
  expect(users.all()).toEqual(beforeUsers);
  expect(accounts.all()).toEqual(beforeAccounts);
  expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
  expect(db.query("PRAGMA index_list(user)").all()).toContainEqual(
    expect.objectContaining({ name: "user_admin_status_created_at_idx" }),
  );
});
