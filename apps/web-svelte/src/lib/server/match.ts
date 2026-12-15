import { getPublicMatchContract } from "@tetraboard/protocol";
import { matchShareMetadata } from "@tetraboard/protocol/match-sharing";
import { roomShareMetadata } from "@tetraboard/protocol/room-sharing";
import { readPublic, type PublicEnvironment, type SetHeaders } from "./publicPage.ts";

export function replayPage(set: SetHeaders, matchId: string, url: URL) {
  set({ "Cache-Control": "no-store", "X-Robots-Tag": "noindex, follow" });
  return { matchId, position: url.searchParams.get("position"), shell: { ownMain: true } };
}

export async function publicMatchPage(
  env: PublicEnvironment,
  set: SetHeaders,
  matchId: string,
  url: URL,
) {
  const page = replayPage(set, matchId, url);
  // Worker と同じく、共有カードを取得できなくても HTML は 200 で返す。
  const contract = getPublicMatchContract;
  const params = contract.params.safeParse({ matchId: url.pathname.split("/")[2] });
  const match = params.success
    ? (await readPublic(env, "/api" + contract.pathFor(params.data.matchId), contract.response))
        .data?.match
    : null;
  return {
    ...page,
    metadata: match ? matchShareMetadata(url.origin, match) : roomShareMetadata(url.origin, null),
  };
}
