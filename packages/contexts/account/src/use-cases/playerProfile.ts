import type {
  GameId,
  PlayerProfile,
  PlayerProfileQueryTarget,
  ProfileRating,
  AccountStats,
} from "@tetraboard/protocol";
import type { CurrentProfile } from "../domain/currentProfiles";
import type { ProfilePolicy } from "../domain/profile";
import type { AccountProfiles } from "./ports";
import { readCurrentProfiles } from "./currentProfiles";
export type PlayerProfileQuery = PlayerProfileQueryTarget & {
  game: GameId;
  includeRating?: "1";
  includeBadges?: "1";
  includeStats?: "1";
  includeDetails?: "1";
  includeShogiRating?: "1";
  includeReversiRating?: "1";
};
export type PlayerProfileAppearanceQuery = Extract<
  PlayerProfileQuery,
  { source: "room" | "match" }
>;
type AccountCard = Extract<PlayerProfile, { kind: "account" }>;
type PublicProfileInput = Pick<CurrentProfile, "name" | "username">;
type PublicProfileCandidate = PublicProfileInput &
  Pick<CurrentProfile, "isAnonymous"> & { profileCompleted: number | null };
export type ProfileFailure = { status: 400 | 404 | 410; message: string };
export type ProfileSource =
  | ProfileFailure
  | {
      accountId: string | null;
      rating?: ProfileRating;
      appearance?: Exclude<PlayerProfile, AccountCard>;
      retired?: boolean;
    };
export interface PlayerProfilePorts {
  profiles: AccountProfiles;
  policy: ProfilePolicy;
  validProfile(profile: PublicProfileInput): boolean;
  source(target: PlayerProfileAppearanceQuery): Promise<ProfileSource>;
  avatarFrame(accountId: string): Promise<boolean>;
  stats(accountId: string, game: GameId): Promise<AccountStats>;
  rating(accountId: string, game: GameId): Promise<ProfileRating | undefined>;
  shogiRating(accountId: string): Promise<AccountCard["shogiRating"]>;
  reversiRating(accountId: string): Promise<AccountCard["reversiRating"]>;
  badges(game: GameId, stats: AccountStats): NonNullable<AccountCard["badges"]>;
}
const unavailable = (): ProfileFailure => ({
  status: 404,
  message: "プロフィールを表示できません。",
});
type PublicProfileReader = Pick<PlayerProfilePorts, "profiles" | "policy" | "validProfile">;

export async function resolvePublicPlayer(r: PublicProfileReader, profileId: string) {
  return resolvePublicAccount(r, await r.profiles.accountId(profileId));
}

export async function readPlayerProfile(
  r: PlayerProfilePorts,
  target: PlayerProfileQuery,
): Promise<PlayerProfile | ProfileFailure> {
  if (target.source === "profile") {
    const resolved = await resolvePublicPlayer(r, target.profileId);
    return resolved ? readAccountCard(r, target, resolved) : unavailable();
  }
  if (target.source === "username") {
    const accountId = await r.profiles.accountIdByUsername(target.username);
    const resolved = await resolvePublicAccount(r, accountId);
    if (!matchesUsername(resolved, accountId, target.username)) return unavailable();
    const card = await readAccountCard(r, target, resolved);
    const current = await resolvePublicAccount(r, accountId);
    return matchesUsername(current, accountId, target.username) &&
      current.profileId === resolved.profileId
      ? card
      : unavailable();
  }
  const source = await r.source(target);
  if ("status" in source) return source;
  if (source.appearance?.kind === "cpu") return source.appearance;
  if (source.retired) return { status: 404, message: "退会したプレイヤーです。" };
  if (source.appearance && !source.accountId) return source.appearance;
  const resolved = await resolvePublicAccount(r, source.accountId);
  return resolved ? readAccountCard(r, target, resolved, source.rating) : unavailable();
}

type ResolvedPublicAccount = NonNullable<Awaited<ReturnType<typeof resolvePublicAccount>>>;

function matchesUsername(
  player: ResolvedPublicAccount | null,
  accountId: string | null,
  username: string,
): player is ResolvedPublicAccount {
  return (
    player !== null &&
    player.accountId === accountId &&
    !player.profile.isAnonymous &&
    player.profile.username?.toLowerCase() === username
  );
}

async function resolvePublicAccount(r: PublicProfileReader, sourceId: string | null) {
  if (!sourceId) return null;
  const accountId = (await r.profiles.mergedAccountId(sourceId)) ?? sourceId;
  const profile = (await readCurrentProfiles(r.profiles, r.policy, [accountId])).get(accountId);
  if (!profile || !canShowPublicPlayerProfile(profile, r.validProfile)) return null;
  if (!profile.publicProfileId) throw new Error("Public profile ID is missing");
  return { accountId, profile, profileId: profile.publicProfileId };
}

export function canShowPublicPlayerProfile(
  profile: PublicProfileCandidate,
  validProfile: PlayerProfilePorts["validProfile"],
): boolean {
  return Boolean(profile.profileCompleted && (profile.isAnonymous || validProfile(profile)));
}

async function readAccountCard(
  r: PlayerProfilePorts,
  target: PlayerProfileQuery,
  { accountId, profile, profileId }: ResolvedPublicAccount,
  rating?: ProfileRating,
): Promise<PlayerProfile> {
  const stats = await r.stats(accountId, target.game);
  if (target.includeRating === "1" && !profile.isAnonymous) {
    if (target.source === "profile" || target.source === "username")
      rating = await r.rating(accountId, target.game);
  } else rating = undefined;
  const shogiRating =
    target.game === "shogi" && target.includeShogiRating === "1" && !profile.isAnonymous
      ? await r.shogiRating(accountId)
      : undefined;
  const reversiRating =
    target.game === "reversi" && target.includeReversiRating === "1" && !profile.isAnonymous
      ? await r.reversiRating(accountId)
      : undefined;
  const showAvatarFrame = !profile.isAnonymous && (await r.avatarFrame(accountId));
  return {
    kind: "account",
    ...(profile.isAnonymous ? { isGuest: true } : {}),
    profileId,
    name: profile.name,
    username: profile.username,
    avatarUrl: profile.avatarUrl,
    ...(showAvatarFrame ? { avatarFrame: "gold" } : {}),
    ...(target.includeDetails === "1" && !profile.isAnonymous
      ? { profileMessage: profile.profileMessage, favoriteGames: profile.favoriteGames }
      : {}),
    game: target.game,
    ...(shogiRating ? { shogiRating } : {}),
    ...(reversiRating ? { reversiRating } : {}),
    ...(rating ? { rating } : {}),
    ...(target.includeBadges === "1" ? { badges: r.badges(target.game, stats) } : {}),
    stats:
      target.includeStats === "1" || "wins" in stats
        ? stats
        : {
            singles: { total: stats.singles.total, first: stats.singles.first },
            doubles: { total: stats.doubles.total, wins: stats.doubles.wins },
          },
  };
}
