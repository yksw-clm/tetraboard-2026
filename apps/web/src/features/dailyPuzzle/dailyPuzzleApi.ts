import {
  dailyPuzzleImportResponseSchema,
  dailyPuzzleRecordSchema,
  dailyPuzzleResponseSchema,
  type DailyPuzzleImportInput,
  type DailyPuzzleResponse,
  type DailyPuzzleResultInput,
} from "@tetraboard/protocol/daily-puzzles";

const api = "/api/daily-puzzles";

export async function fetchDailyPuzzle(number: string, signal: AbortSignal) {
  const response = await fetch(`${api}/${encodeURIComponent(number)}`, { signal });
  if (response.status === 404) return null;
  return readResponse(response, dailyPuzzleResponseSchema.parse);
}

export async function postDailyPuzzleResult(
  number: number,
  result: DailyPuzzleResultInput,
  signal: AbortSignal,
) {
  return readResponse(
    await post(`${number}/results`, result, signal),
    dailyPuzzleRecordSchema.parse,
  );
}

export async function importDailyPuzzleResults(
  results: DailyPuzzleImportInput["results"],
  signal: AbortSignal,
) {
  const { record } = await readResponse(
    await post("results/import", { results }, signal),
    dailyPuzzleImportResponseSchema.parse,
  );
  return record;
}

async function readResponse<T>(response: Response, parse: (data: unknown) => T): Promise<T> {
  if (!response.ok) throw new Error(`Daily puzzle HTTP ${response.status}`);
  return parse(await response.json());
}

function post(path: string, body: unknown, signal: AbortSignal) {
  return fetch(`${api}/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
}

export type DailyPuzzleRound = Pick<DailyPuzzleResponse, "number" | "date">;
