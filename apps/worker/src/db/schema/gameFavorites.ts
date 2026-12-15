// ★の機能は ADR 0027 で取り消しました。表は、この変更が開発環境に出た後の migration で消します。
import { integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { user } from "./auth";

export const accountGameFavorites = sqliteTable(
  "account_game_favorites",
  {
    accountId: text("account_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    game: text("game").notNull(),
    createdAtMs: integer("created_at_ms").notNull(),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.game] })],
);
