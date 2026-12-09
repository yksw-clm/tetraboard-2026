import type { GameId } from "@tetraboard/protocol/games";
import { gameCatalog } from "@tetraboard/protocol/games";
import type { PlayerProfile, ProfileRating, RoomMode } from "@tetraboard/protocol";
import { cn } from "@heroui/react";
import { PlayerAvatar } from "../room/PlayerAvatar";
import { formatPlayerStatsSummary } from "./playerStatsSummary";
import { AppButton } from "../../shared/ui/AppButton";
import { AppIcon } from "../../shared/ui/AppIcon";
import { gameAccentClasses } from "../../shared/ui/appTheme";
import type { ProfileState } from "./playerProfileStore";
import { PlayerBadges } from "../badges/PlayerBadges";
import { LobbyBoardPreview } from "../lobby/LobbyBoardPreview";
import { ProfileFavoriteGames, ProfileMessage } from "./ProfileDetails";
import { includesRatedStats, statsScopeLabel } from "../account/statsPresentation";
import { PlayerPageLink } from "./PlayerPageLink";
import { useId } from "react";
import { useMatch } from "react-router";

export type PublicAccountProfile = Extract<PlayerProfile, { kind: "account" }>;

export function PlayerProfileCard({
  state,
  localProfile,
  game,
  mode,
  onRetry,
  showRating = true,
}: {
  state: ProfileState;
  localProfile?: PlayerProfile;
  game: GameId;
  mode: RoomMode;
  onRetry: () => void;
  showRating?: boolean;
}) {
  const profile = state.profile ?? localProfile;
  if (!profile || (state.loading && !localProfile))
    return (
      <div className="flex flex-col items-start gap-2 pr-8" role="status">
        <p className="m-0 text-sm">
          {state.loading
            ? "プレイヤー情報を読み込んでいます…"
            : (state.error ?? "プレイヤー情報は準備中です。")}
        </p>
        {state.error && (
          <AppButton
            size="compact"
            appearance="secondary"
            isPending={state.loading}
            onPress={onRetry}
          >
            再試行
          </AppButton>
        )}
      </div>
    );
  const name = profile.kind === "cpu" ? (profile.name ?? `CPU Lv${profile.level}`) : profile.name;
  const linkedProfile = state.profile?.kind === "account" ? state.profile : null;
  const isGuest = profile.kind === "guest" || (profile.kind === "account" && profile.isGuest);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex min-w-0 items-center gap-3 pr-8">
        <PlayerAvatar
          appearance={
            profile.kind === "cpu" ? profile : { kind: "human", avatarUrl: profile.avatarUrl }
          }
          className="size-12"
          frameTarget={
            linkedProfile && !linkedProfile.isGuest
              ? { source: "profile", profileId: linkedProfile.profileId }
              : undefined
          }
        />
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="m-0 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 font-bold leading-snug">
            {linkedProfile ? (
              <PlayerNameLink profile={linkedProfile} game={game} mode={mode} />
            ) : (
              <span className="min-w-0 wrap-anywhere">{name}</span>
            )}
            {isGuest && (
              <span className="inline-flex shrink-0 rounded-full border border-neutral-200 bg-neutral-100 px-1.5 py-px text-[11px] leading-4 font-semibold text-neutral-600">
                ゲスト
              </span>
            )}
          </p>
          {profile.kind === "account" && !profile.isGuest && profile.username && (
            <p className="m-0 text-xs text-neutral-600 wrap-anywhere">@{profile.username}</p>
          )}
          {profile.kind === "cpu" && profile.cpuProfile && (
            <p className="m-0 text-xs text-neutral-600 wrap-anywhere">
              CPU Lv{profile.cpuProfile.level}・{profile.cpuProfile.style}
            </p>
          )}
        </div>
      </div>
      {profile.kind === "account" ? (
        <>
          {!isGuest && <ProfileMessage text={profile.profileMessage} />}
          <PlayerCardGame
            profile={profile}
            game={game}
            mode={mode}
            rating={showRating && !isGuest ? profile.rating : undefined}
          />
          {!isGuest && <ProfileFavoriteGames games={profile.favoriteGames} inCard />}
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-control bg-neutral-100 px-2.5 py-2">
            <p className="m-0 text-xs text-neutral-600">
              {profile.kind === "guest" ? "ID・戦績なし" : "戦績集計対象外"}
            </p>
            {showRating && profile.kind === "cpu" && profile.rating && (
              <ProfileRatingLabel rating={profile.rating} />
            )}
          </div>
          {localProfile && state.loading && (
            <p role="status" className="m-0 text-sm">
              プレイヤー情報を読み込んでいます…
            </p>
          )}
          {localProfile && state.error && (
            <div>
              <p role="alert" className="m-0 text-sm">
                {state.error}
              </p>
              <AppButton size="compact" appearance="secondary" onPress={onRetry}>
                再試行
              </AppButton>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function PlayerNameLink({
  profile,
  game,
  mode,
}: {
  profile: PublicAccountProfile;
  game: GameId;
  mode: RoomMode;
}) {
  const isRoom = Boolean(useMatch("/rooms/:id"));
  const descriptionId = useId();
  return (
    <>
      <PlayerPageLink
        profile={{
          profileId: profile.profileId,
          username: profile.isGuest ? null : profile.username,
        }}
        game={game}
        mode={mode}
        className="inline-flex min-w-0 items-center gap-1 rounded-sm text-brand underline underline-offset-2 focus-visible:outline-[3px] focus-visible:outline-focus focus-visible:outline-offset-2"
        target={isRoom ? "_blank" : undefined}
        rel={isRoom ? "noopener noreferrer" : undefined}
        aria-describedby={isRoom ? descriptionId : undefined}
      >
        <span className="min-w-0 wrap-anywhere">{profile.name}</span>
        {isRoom && <AppIcon name="externalLink" className="size-3.5" />}
      </PlayerPageLink>
      {isRoom && (
        <span id={descriptionId} hidden>
          新しいタブで開く
        </span>
      )}
    </>
  );
}

function PlayerCardGame({
  profile,
  game,
  mode,
  rating,
}: {
  profile: PublicAccountProfile;
  game: GameId;
  mode: RoomMode;
  rating?: ProfileRating;
}) {
  const { name, hasModes } = gameCatalog[game];
  const gameLabel = hasModes ? `${name}・${mode === "singles" ? "シングルス" : "ダブルス"}` : name;
  return (
    <section
      aria-label={gameLabel}
      className={cn(
        gameAccentClasses[game],
        "flex min-w-0 flex-col gap-1.5 rounded-control bg-[color-mix(in_srgb,var(--game-accent)_6%,white)] p-2.5",
      )}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <p className="m-0 flex min-w-0 items-center gap-1.5 text-xs font-semibold text-[var(--game-accent)]">
          <LobbyBoardPreview game={game} compact className="!w-4 !rotate-0 !shadow-none" />
          <span className="min-w-0 wrap-anywhere">{gameLabel}</span>
        </p>
        {rating && <ProfileRatingLabel rating={rating} />}
      </div>
      <div>
        <p className="m-0 text-xs tabular-nums wrap-anywhere">
          {formatPlayerStatsSummary(profile.stats, mode)}
        </p>
        {!includesRatedStats(game, mode) && (
          <p className="m-0 text-xs text-neutral-600">{statsScopeLabel(game, mode)}</p>
        )}
      </div>
      {hasModes && mode === "singles" && <PlayerBadges game={game} badges={profile.badges} />}
    </section>
  );
}

export function PlayerProfileId({ profile }: { profile: PublicAccountProfile }) {
  return (
    <p className="m-0 text-sm text-muted wrap-anywhere">
      {profile.username && `@${profile.username}`}
      {profile.isGuest && <span className={profile.username ? "ml-2" : undefined}>ゲスト</span>}
    </p>
  );
}

export function PublicPlayerStats({
  profile,
  game,
  mode,
}: {
  profile: PublicAccountProfile;
  game: GameId;
  mode: RoomMode;
}) {
  return (
    <div className="flex flex-col gap-3">
      <div>
        <p className="m-0 text-xs text-muted">{statsScopeLabel(game, mode)}</p>
      </div>
      <p className="m-0 text-xs tabular-nums wrap-anywhere">
        {formatPlayerStatsSummary(profile.stats, mode)}
      </p>
      {gameCatalog[game].hasModes && mode === "singles" && (
        <PlayerBadges game={game} badges={profile.badges} />
      )}
    </div>
  );
}

function ProfileRatingLabel({ rating }: { rating: ProfileRating }) {
  const label =
    rating.timing === "current"
      ? "現在のレート"
      : rating.timing === "reference"
        ? "基準レート"
        : "対局前レート";
  return (
    <p className="m-0 ml-auto flex min-w-0 items-center gap-1.5 text-sm font-semibold tabular-nums">
      <AppIcon name="trophy" className="size-4" />
      <span className="sr-only">{label} </span>
      <span className="min-w-0 wrap-anywhere">
        {rating.status === "rated"
          ? Math.round(rating.rating)
          : rating.status === "placement"
            ? "認定中"
            : "記録なし"}
      </span>
    </p>
  );
}
