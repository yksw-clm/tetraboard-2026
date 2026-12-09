import { Hono } from "hono";
import { z } from "zod";
import {
  avatarFramesHeader,
  getPlayerGameRatingsContract,
  getPlayerProfileContract,
  getPlayerTournamentWinsContract,
  listPlayerMatchesContract,
  ratedMatchmakingGameIds,
  supporterBadgePlayerPath,
} from "@tetraboard/protocol";
import { readPlayerProfile, resolvePublicPlayer } from "@tetraboard/context-account";
import { readMatchHistory } from "@tetraboard/context-record";
import { playerProfilePorts } from "../adapters/account/playerProfile";
import { readSupporterBadgeMonths } from "../adapters/payments/supporterBadges";
import { readGameRatingSummary } from "../adapters/matchmaking/ratedMatchmaking";
import { readStoredMatch } from "../adapters/record/matchDataContracts";
import { participantProfiles } from "../adapters/record/matchProfiles";
import { D1MatchReadStore } from "../adapters/record/matchReadStore";
import {
  countPlayerTournamentWins,
  readPlayerTournamentWins,
} from "../adapters/tournament/playerTournamentWins";
export const playerProfileRoutes = new Hono<{ Bindings: Env }>();

const badgeProfileId = z.uuid();
playerProfileRoutes.get(supporterBadgePlayerPath, async (c) => {
  c.header("Cache-Control", "no-store");
  const id = badgeProfileId.safeParse(c.req.param("profileId"));
  if (!id.success) return c.json({ months: null }, 404);
  try {
    const player = await resolvePublicPlayer(playerProfilePorts(c.env, false), id.data);
    const months =
      player && !player.profile.isAnonymous && player.profileId === id.data
        ? await readSupporterBadgeMonths(c.env, player.accountId, player.profileId)
        : null;
    return c.json({ months });
  } catch {
    return c.json({ months: null }, 503);
  }
});

playerProfileRoutes.get(getPlayerProfileContract.path, async (c) => {
  c.header("Cache-Control", "no-store");
  const query = getPlayerProfileContract.query.safeParse(c.req.query());
  if (!query.success)
    return c.json({ message: "プレイヤー情報の取得条件が正しくありません。" }, 400);
  try {
    const result = await readPlayerProfile(
      playerProfilePorts(c.env, c.req.header(avatarFramesHeader) !== "1"),
      query.data,
    );
    if ("status" in result) return c.json({ message: result.message }, result.status);
    return c.json(getPlayerProfileContract.response.parse(result));
  } catch {
    console.error("Player profile request failed");
    return c.json({ message: "プレイヤー情報を取得できませんでした。" }, 503);
  }
});

playerProfileRoutes.get(getPlayerTournamentWinsContract.path, async (c) => {
  c.header("Cache-Control", "no-store");
  const contract = getPlayerTournamentWinsContract;
  const params = contract.params.safeParse(c.req.param());
  const query = contract.query.safeParse(c.req.query());
  if (
    !params.success ||
    !query.success ||
    Object.values(c.req.queries()).some((values) => values.length > 1)
  )
    return c.json({ message: "大会の優勝歴の取得条件が正しくありません。" }, 400);
  try {
    const ports = playerProfilePorts(c.env);
    const { profileId: requestedProfileId } = params.data;
    const player = await resolvePublicPlayer(ports, requestedProfileId);
    if (!player) return c.json({ message: "プロフィールを表示できません。" }, 404);
    const { accountId, profileId } = player;
    const result =
      "view" in query.data
        ? contract.historyResponse.parse({
            profileId,
            ...(await readPlayerTournamentWins(c.env.APP_DB, accountId, query.data.cursor)),
          })
        : contract.countResponse.parse({
            profileId,
            ...(await countPlayerTournamentWins(c.env.APP_DB, accountId)),
          });
    const current = await resolvePublicPlayer(ports, requestedProfileId);
    if (current?.accountId !== accountId || current.profileId !== profileId)
      return c.json({ message: "プロフィールを表示できません。" }, 404);
    return c.json(result);
  } catch {
    console.error("Player tournament wins request failed");
    return c.json({ message: "大会の優勝歴を取得できませんでした。" }, 503);
  }
});

playerProfileRoutes.get(getPlayerGameRatingsContract.path, async (c) => {
  c.header("Cache-Control", "no-store");
  const params = getPlayerGameRatingsContract.params.safeParse(c.req.param());
  if (!params.success) return c.json({ message: "レートの取得条件が正しくありません。" }, 400);
  try {
    const ports = playerProfilePorts(c.env);
    const { profileId } = params.data;
    const player = await resolvePublicPlayer(ports, profileId);
    if (!player) return c.json({ message: "プロフィールを表示できません。" }, 404);
    const games = player.profile.isAnonymous
      ? null
      : Object.fromEntries(
          await Promise.all(
            ratedMatchmakingGameIds.map(async (game) => [
              game,
              await readGameRatingSummary(c.env.APP_DB, game, player.accountId),
            ]),
          ),
        );
    const current = await resolvePublicPlayer(ports, profileId);
    if (
      current?.accountId !== player.accountId ||
      current.profileId !== player.profileId ||
      current.profile.isAnonymous !== player.profile.isAnonymous
    )
      return c.json({ message: "プロフィールを表示できません。" }, 404);
    return c.json(
      getPlayerGameRatingsContract.response.parse({ profileId: current.profileId, games }),
    );
  } catch {
    console.error("Player game ratings request failed");
    return c.json({ message: "レートを取得できませんでした。" }, 503);
  }
});

playerProfileRoutes.get(listPlayerMatchesContract.path, async (c) => {
  c.header("Cache-Control", "no-store");
  const params = listPlayerMatchesContract.params.safeParse(c.req.param());
  const query = listPlayerMatchesContract.query.safeParse(c.req.query());
  if (!params.success || !query.success)
    return c.json({ message: "棋譜の取得条件が正しくありません。" }, 400);
  try {
    const ports = playerProfilePorts(c.env);
    const { profileId } = params.data;
    const player = await resolvePublicPlayer(ports, profileId);
    if (!player) return c.json({ message: "プロフィールを表示できません。" }, 404);
    const db = c.env.APP_DB;
    const { matches } = await readMatchHistory(
      new D1MatchReadStore(db),
      { accountId: player.accountId, ...query.data, cursor: null, filter: "all" },
      readStoredMatch,
      (records) => participantProfiles(db, records),
      { includeMoveCount: true, includeMatchKind: true },
    );
    const current = await resolvePublicPlayer(ports, profileId);
    if (current?.accountId !== player.accountId || current.profileId !== player.profileId)
      return c.json({ message: "プロフィールを表示できません。" }, 404);
    return c.json(listPlayerMatchesContract.response.parse({ matches }));
  } catch {
    console.error("Player matches request failed");
    return c.json({ message: "棋譜を取得できませんでした。もう一度お試しください。" }, 503);
  }
});
