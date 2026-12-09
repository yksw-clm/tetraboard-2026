import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { user } from "./auth";

export const dailyPuzzles = sqliteTable(
  "daily_puzzles",
  {
    number: integer("number").notNull(),
    date: text("date").notNull(),
    game: text("game").notNull(),
    puzzleJson: text("puzzle_json").notNull(),
    puzzleKey: text("puzzle_key").notNull(),
    createdAtMs: integer("created_at_ms").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.number, t.game] }),
    uniqueIndex("daily_puzzles_date_game_unique").on(t.date, t.game),
    index("daily_puzzles_date").on(t.date),
  ],
);

export const dailyPuzzleResults = sqliteTable(
  "daily_puzzle_results",
  {
    accountId: text("account_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    game: text("game").notNull(),
    result: text("result", { enum: ["cleared", "gave_up"] }).notNull(),
    finishedAtMs: integer("finished_at_ms").notNull(),
    onDay: integer("on_day").notNull(),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.number, t.game] })],
);
