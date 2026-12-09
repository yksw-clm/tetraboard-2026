import {
  dailyPuzzleImportResponseSchema,
  dailyPuzzleResponseSchema,
  type DailyPuzzleImportInput,
  type DailyPuzzleResponse,
} from "@tetraboard/protocol/daily-puzzles";

const api = "/api/daily-puzzles";

export async function fetchDailyPuzzle(number: string, signal: AbortSignal) {
  const response = await fetch(`${api}/${encodeURIComponent(number)}`, { signal });
  if (response.status === 404) return null;
  return readResponse(response, dailyPuzzleResponseSchema.parse);
}

export async function importDailyPuzzleResults(
  results: DailyPuzzleImportInput["results"],
  signal: AbortSignal,
) {
  await readResponse(
    await fetch(`${api}/results/import`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ results }),
      signal,
    }),
    dailyPuzzleImportResponseSchema.parse,
  );
}

async function readResponse<T>(response: Response, parse: (data: unknown) => T): Promise<T> {
  if (!response.ok) throw new Error(`Daily puzzle HTTP ${response.status}`);
  return parse(await response.json());
}

export type DailyPuzzleRound = Pick<DailyPuzzleResponse, "number" | "date">;
