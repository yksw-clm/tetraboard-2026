import { matchHistoryGroups } from "../components/matches/matchHistoryGroups.ts";
import {
  getPlayerProfileContract,
  playerProfileReferenceSchema,
  usernameSchema,
  avatarFramesHeaders,
  badgeDefinitions,
  getBadgeIds,
  getPlayerGameRatingsContract,
  getPlayerTournamentWinsContract,
  listPlayerMatchesContract,
  isRatedMatchmakingGame,
  ratedMatchmakingRules,
  type RoomMode,
} from "@tetraboard/protocol";
import {
  defaultGameId,
  gameCatalog,
  isGameId,
  gameIds,
  type GameId,
} from "@tetraboard/protocol/games";
import {
  publicHeaders,
  readPublic,
  type PublicEnvironment,
  type SetHeaders,
} from "./publicPage.ts";
import { gameThemes } from "../appTheme.ts";
import {
  playerGameQuery,
  playerProfileApiUrl,
  playerUsernamePath,
} from "../components/players/playerProfileQuery.ts";
import { statsScopeLabel } from "../components/players/statsPresentation.ts";
import { formatPlayerStatsSummary } from "../components/players/playerStatsSummary.ts";

function playerTarget({ profileId, handle }: { profileId?: string; handle?: string }) {
  if (handle?.startsWith("@")) {
    const username = usernameSchema.safeParse(handle);
    return username.success ? { source: "username" as const, username: username.data } : null;
  }
  return playerProfileReferenceSchema.safeParse({ source: "profile", profileId }).data ?? null;
}
async function readPlayer(
  env: PublicEnvironment,
  target: ReturnType<typeof playerTarget>,
  game: GameId,
  mode: RoomMode,
) {
  if (!target) return { status: 404 } as const;
  const requestProfile = () =>
    readPublic(
      env,
      playerProfileApiUrl(target, game, { includeRating: false }),
      getPlayerProfileContract.response,
      avatarFramesHeaders,
    );
  const result = await requestProfile();
  const profile = result.data;
  if (!profile) return { status: result.status === 404 ? 404 : 503 } as const;
  if (
    profile.kind !== "account" ||
    profile.game !== game ||
    (target.source === "username" && (profile.isGuest || profile.username !== target.username))
  )
    return { status: 503 } as const;
  const id = profile.profileId;
  const path = (template: string) => "/api" + template.replace(":profileId", id);
  const [history, ratings, wins] = await Promise.all([
    readPublic(
      env,
      path(listPlayerMatchesContract.path) + "?" + playerGameQuery(game, mode),
      listPlayerMatchesContract.response,
    ),
    profile.isGuest
      ? null
      : readPublic(
          env,
          path(getPlayerGameRatingsContract.path),
          getPlayerGameRatingsContract.response,
        ),
    readPublic(
      env,
      path(getPlayerTournamentWinsContract.path),
      getPlayerTournamentWinsContract.countResponse,
    ),
  ]);
  if (history.status === 404) return { status: 404 } as const;
  // 大会の読み取り中にプレイヤーが非公開になった場合だけ、表示済みの情報も取り下げます。
  if (wins.status === 404 && (await requestProfile()).status === 404)
    return { status: 404 } as const;
  const games = ratings?.data?.profileId === id ? ratings.data.games : null;
  const labels: Partial<Record<GameId, string | number>> = {};
  for (const key of gameIds) {
    if (!isRatedMatchmakingGame(key)) continue;
    const summary = games?.[key];
    if (summary?.status === "rated") labels[key] = summary.rating;
    if (summary?.status === "placement")
      labels[key] = `認定戦 ${summary.games}/${ratedMatchmakingRules[key].placementGames}`;
  }
  const badges =
    gameCatalog[game].hasModes && mode === "singles"
      ? getBadgeIds(game).flatMap((key) => {
          const b = profile.badges?.find((item) => item.id === key);
          const definition = badgeDefinitions[key];
          return b
            ? [{ b, label: `${definition.name}・星${b.tier}・${b.value}${definition.unit}` }]
            : [];
        })
      : [];
  return {
    status: 200 as const,
    profile,
    labels,
    badges,
    scope: statsScopeLabel(game, mode),
    summary: formatPlayerStatsSummary(profile.stats, mode),
    matches:
      history.data?.matches.map((match) => ({ match, groups: matchHistoryGroups(match) })) ?? null,
    wins: wins.data?.profileId === id ? wins.data.count : null,
    canonical: !profile.isGuest && profile.username ? playerUsernamePath(profile.username) : null,
  };
}

export async function playerPage(
  env: PublicEnvironment,
  set: SetHeaders,
  url: URL,
  params: { profileId?: string; handle?: string },
) {
  publicHeaders(set);
  const target = playerTarget(params);
  const selected = url.searchParams.get("game");
  const game = isGameId(selected) ? selected : defaultGameId;
  const mode: RoomMode =
    gameCatalog[game].hasModes && url.searchParams.get("mode") === "doubles"
      ? "doubles"
      : "singles";
  return {
    shell: { homeLabel: "TetraBoard ロビー", theme: gameThemes[game], ownMain: true },
    target,
    game,
    mode,
    result: await readPlayer(env, target, game, mode),
  };
}
