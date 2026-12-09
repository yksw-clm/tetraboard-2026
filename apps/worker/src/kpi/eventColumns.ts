import type { QueryRow } from "./query";

export function eventText(row: QueryRow, column: string): string {
  const value = row[column];
  if (typeof value !== "string") throw new Error(`Invalid event column: ${column}`);
  return value;
}

export function eventNumber(row: QueryRow, column: string): number {
  const value = row[column];
  if (
    (typeof value !== "number" && typeof value !== "string") ||
    value === "" ||
    !Number.isFinite(Number(value)) ||
    Number(value) < 0
  )
    throw new Error(`Invalid event column: ${column}`);
  return Number(value);
}

export function eventTimestamp(row: QueryRow): number {
  const timestamp = eventText(row, "timestamp");
  // Analytics Engine のタイムゾーンなしの時刻も UTC として扱います。
  const atMs = Date.parse(
    /(?:Z|[+-]\d{2}:?\d{2})$/i.test(timestamp) ? timestamp : `${timestamp.replace(" ", "T")}Z`,
  );
  if (!Number.isFinite(atMs)) throw new Error("Invalid event timestamp");
  return atMs;
}
