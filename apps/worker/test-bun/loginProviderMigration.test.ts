import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";

const migrations = new URL("../migrations/", import.meta.url);
const filename = "0065_login_provider_links.sql";
const sql = (file: string) => readFileSync(new URL(file, migrations), "utf8");

function oldDatabase() {
  const db = new Database(":memory:");
  db.exec("PRAGMA foreign_keys=ON");
  for (const file of readdirSync(migrations)
    .filter((name) => name.endsWith(".sql") && name < filename)
    .sort())
    db.exec(sql(file));
  db.exec(`INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt,profileCompleted,publicProfileId)
    VALUES('legacy','旧登録者','legacy@example.test',1,1,2,1,'legacy-public');
    INSERT INTO account(id,userId,providerId,accountId,createdAt,updatedAt)
    VALUES('original','legacy','google','original-subject',1,2);
    INSERT INTO session(id,userId,token,createdAt,updatedAt,expiresAt)
    VALUES('old-session','legacy','old-token',1,2,3);
    INSERT INTO deleted_accounts(id,requested_at_ms,receipt_hash,provider,revocation_token)
    VALUES('deleting',1,'receipt','discord','legacy-sealed');`);
  return db;
}

test("旧 Google 登録、認証方式不明のセッション、処理中の退会解除資格をそのまま移行する", () => {
  using db = oldDatabase();
  db.exec(sql(filename));
  expect(db.query("SELECT userId,accountId,addedLoginProvider FROM account").get()).toEqual({
    userId: "legacy",
    accountId: "original-subject",
    addedLoginProvider: 0,
  });
  expect(db.query("SELECT id,loginProvider FROM session").get()).toEqual({
    id: "old-session",
    loginProvider: null,
  });
  expect(db.query("SELECT provider,revocation_token FROM deleted_accounts").get()).toEqual({
    provider: "discord",
    revocation_token: "legacy-sealed",
  });
  expect(db.query("SELECT name,publicProfileId FROM user").get()).toEqual({
    name: "旧登録者",
    publicProfileId: "legacy-public",
  });
});

test("旧登録に同じ本人・同じプロバイダーの重複があると行を変更せず migration を停止する", () => {
  using db = oldDatabase();
  db.exec(`INSERT INTO account(id,userId,providerId,accountId,createdAt,updatedAt)
    VALUES('conflicting','legacy','google','other-subject',1,2)`);
  expect(() => db.transaction(() => db.exec(sql(filename)))()).toThrow(/UNIQUE constraint/);
  expect(db.query("SELECT id FROM account ORDER BY id").all()).toEqual([
    { id: "conflicting" },
    { id: "original" },
  ]);
  expect(
    db.query("SELECT name FROM sqlite_master WHERE name='login_provider_links'").get(),
  ).toBeNull();
});

test("同じ本人でスロットを一意とするのは Google と Discord だけです", () => {
  using db = oldDatabase();
  db.exec(sql(filename));
  const add = db.query(`INSERT INTO account(id,userId,providerId,accountId,createdAt,updatedAt)
    VALUES(?,'legacy',?,?,1,2)`);
  add.run("discord-a", "discord", "first");
  expect(() => add.run("discord-b", "discord", "second")).toThrow(/UNIQUE constraint/);
  add.run("other-a", "other", "first");
  add.run("other-b", "other", "second");
  expect(db.query("SELECT COUNT(*) AS count FROM account WHERE providerId='other'").get()).toEqual({
    count: 2,
  });
});

test("追加の再認可 migration は処理中ジョブを従来の解除条件で維持します", () => {
  using db = oldDatabase();
  db.exec(sql(filename));
  db.exec(
    "INSERT INTO deletion_revocations(account_id,provider,token) VALUES('deleting','google','queued-sealed')",
  );
  db.exec(sql("0066_deletion_provider_authorization.sql"));
  expect(
    db.query("SELECT account_id,provider,token,require_success FROM deletion_revocations").get(),
  ).toEqual({
    account_id: "deleting",
    provider: "google",
    token: "queued-sealed",
    require_success: 0,
  });
});

test("解除占有 migration は旧・新の処理中資格を維持し、外部送信の証跡を資格に結び付ける", () => {
  using db = oldDatabase();
  db.exec(sql(filename));
  db.exec(sql("0066_deletion_provider_authorization.sql"));
  db.exec(
    "INSERT INTO deletion_revocations(account_id,provider,token) VALUES('deleting','google','queued-sealed')",
  );
  db.exec(sql("0067_deletion_revocation_claims.sql"));
  expect(
    db
      .query(
        "SELECT revocation_token,revocation_claim_id,revocation_claim_until_ms FROM deleted_accounts",
      )
      .get(),
  ).toEqual({
    revocation_token: "legacy-sealed",
    revocation_claim_id: null,
    revocation_claim_until_ms: null,
  });
  expect(
    db
      .query(
        "SELECT token,require_success,revocation_confirmed,revocation_claim_id,revocation_claim_until_ms FROM deletion_revocations",
      )
      .get(),
  ).toEqual({
    token: "queued-sealed",
    require_success: 0,
    revocation_confirmed: 0,
    revocation_claim_id: null,
    revocation_claim_until_ms: null,
  });
  db.exec("PRAGMA foreign_keys=ON");
  db.exec("INSERT INTO deletion_revocation_attempts VALUES('sent','deleting','google')");
  expect(() =>
    db.exec(
      "INSERT INTO deletion_revocation_attempts VALUES('wrong-provider','deleting','discord')",
    ),
  ).toThrow(/FOREIGN KEY constraint/);
  expect(() => db.exec("DELETE FROM deletion_revocations")).toThrow(/FOREIGN KEY constraint/);
});
