import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { oauthDatabaseNow } from "../src/adapters/account/providerAuthorizationClock";
import { oauthCredentialProvidersSql } from "../src/db/oauthCredentialProviders";

const migrations = new URL("../migrations/", import.meta.url);
const filename = "0082_x_login_credentials.sql";
const sql = (file: string) => readFileSync(new URL(file, migrations), "utf8");
const insert = `INSERT INTO account(id,userId,providerId,accountId,createdAt,updatedAt,oauth_write_started_at_ms)
  VALUES(?,?,?,?,1,2,${oauthDatabaseNow})`;

function oldDatabase() {
  const db = new Database(":memory:");
  db.exec("PRAGMA foreign_keys=ON");
  for (const file of readdirSync(migrations)
    .filter((name) => name.endsWith(".sql") && name < filename)
    .sort()) {
    if (file === "0069_oauth_write_boundary.sql") {
      db.exec(`INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES
        ('google-user','Google','google@example.test',1,1,2),
        ('discord-user','Discord','discord@example.test',1,1,2);
        INSERT INTO account(id,userId,providerId,accountId,createdAt,updatedAt) VALUES
        ('google-original','google-user','google','google-subject',1,2),
        ('discord-original','discord-user','discord','discord-subject',1,2);`);
    }
    db.exec(sql(file));
  }
  return db;
}

function openBoundary(db: Database) {
  db.exec(`UPDATE oauth_write_boundary SET phase='open',opened_at_ms=${oauthDatabaseNow}-1000,
    database_id='00000000-0000-4000-8000-000000000001' WHERE id=1`);
}

test("閉じた書き込み境界では X の資格を拒否し、開放後の開始証明を持つ資格だけ保存する", () => {
  using db = oldDatabase();
  db.exec(sql(filename));
  const write = db.query(insert);
  expect(() => write.run("x", "google-user", "twitter", "x-subject")).toThrow(
    "oauth registration closed",
  );
  for (const [user, provider] of [
    ["discord-user", "google"],
    ["google-user", "discord"],
  ])
    expect(() => write.run(`closed-${provider}`, user, provider, "closed")).toThrow(
      "oauth registration closed",
    );
  openBoundary(db);
  const withoutProof = db.query(insert.replace(oauthDatabaseNow, "NULL"));
  expect(() => withoutProof.run("x", "google-user", "twitter", "x-subject")).toThrow(
    "oauth registration closed",
  );
  write.run("x", "google-user", "twitter", "x-subject");
  expect(db.query("SELECT oauth_write_started_at_ms FROM account WHERE id='x'").get()).toEqual({
    oauth_write_started_at_ms: null,
  });
  expect(() => write.run("x-duplicate", "google-user", "twitter", "other-subject")).toThrow(
    /UNIQUE constraint failed: account.userId, account.providerId/,
  );
  expect(() => write.run("x-owner", "discord-user", "twitter", "x-subject")).toThrow(
    /UNIQUE constraint failed: account.providerId, account.accountId/,
  );
});

test("移行後も既存資格を保持し、稼働中と更新後の Worker がどちらも追加連携できる", () => {
  using db = oldDatabase();
  openBoundary(db);
  const credentials = db.query("SELECT * FROM account ORDER BY id");
  const boundary = db.query("SELECT * FROM oauth_write_boundary WHERE id=1");
  const previousCredentials = credentials.all();
  const previousBoundary = boundary.get();
  db.exec(sql(filename));
  expect(credentials.all()).toEqual(previousCredentials);
  expect(boundary.get()).toEqual(previousBoundary);

  const upsert = (predicate: string) =>
    db.query(`${insert}
    ON CONFLICT(providerId,accountId) DO NOTHING
    ON CONFLICT(userId,providerId) WHERE ${predicate} DO NOTHING RETURNING id`);
  const previous = upsert(`"providerId" = 'google' OR "providerId" = 'discord'`);
  const current = upsert(`"providerId" IN (${oauthCredentialProvidersSql})`);
  expect(previous.get("added-discord", "google-user", "discord", "added-discord-subject")).toEqual({
    id: "added-discord",
  });
  expect(
    previous.get("extra-discord", "google-user", "discord", "extra-discord-subject"),
  ).toBeNull();
  expect(current.get("added-google", "discord-user", "google", "added-google-subject")).toEqual({
    id: "added-google",
  });
  expect(current.get("extra-google", "discord-user", "google", "extra-google-subject")).toBeNull();
});

test("移行前に X の重複があれば、データと以前の索引を保持して移行を停止する", () => {
  using db = oldDatabase();
  const write = db.query(insert);
  write.run("x-one", "google-user", "twitter", "first");
  write.run("x-two", "google-user", "twitter", "second");
  const rows = db.query("SELECT * FROM account ORDER BY id");
  const schema = db.query("SELECT sql FROM sqlite_schema WHERE tbl_name='account' ORDER BY name");
  const previousRows = rows.all();
  const previousSchema = schema.all();
  expect(() => db.transaction(() => db.exec(sql(filename)))()).toThrow(/UNIQUE constraint/);
  expect(rows.all()).toEqual(previousRows);
  expect(schema.all()).toEqual(previousSchema);
});
