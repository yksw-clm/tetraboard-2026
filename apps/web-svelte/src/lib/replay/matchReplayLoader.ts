import { getMatchContract, getPublicMatchContract } from "@tetraboard/protocol";
import { loadFrames } from "./frames.ts";

export async function loadReplay(matchId: string, publicView: boolean, signal: AbortSignal) {
  const contract = publicView ? getPublicMatchContract : getMatchContract;
  const params = contract.params.safeParse({ matchId });
  if (!params.success) throw new Response(null, { status: 400 });
  const response = await fetch(
    "/api" + contract.pathFor(params.data.matchId) + "?includeMatchKind=1",
    {
      credentials: "include",
      cache: "no-store",
      signal,
    },
  );
  signal.throwIfAborted();
  if (!response.ok) throw new Response(null, { status: response.status });
  const { match } = contract.response.parse(await response.json());
  signal.throwIfAborted();
  return loadFrames(match, signal);
}
