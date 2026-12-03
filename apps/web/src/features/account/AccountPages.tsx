import { SupporterManagementLink } from "./SupporterManagementLink";
import { GuestAccountControls } from "./GuestAccountControls";
import { PrivacyLinks } from "../privacy/PrivacyLinks";
import { RegistrationBenefits } from "./RegistrationBenefits";
import { SocialSignInButtons } from "./SocialSignInButtons";
import { gameCatalog, defaultGameId, type GameId } from "@tetraboard/protocol/games";
import { MatchHistory } from "./MatchHistory";
import { AccountStats } from "./AccountStats";
import { useEffect, useId, useState, useSyncExternalStore, type ReactNode } from "react";
import { Navigate, useSearchParams, useLocation } from "react-router";
import { AppHeader } from "../../shared/ui/AppHeader";
import { AppCard } from "../../shared/ui/AppCard";
import { AppButton, AppButtonLink } from "../../shared/ui/AppButton";
import { AppAvatar } from "../../shared/ui/AppAvatar";
import { AppDialog } from "../../shared/ui/AppDialog";
import type { AccountProfile, RoomMode } from "@tetraboard/protocol";
import { cn } from "@heroui/react";
import { ProfileGameButtons } from "../players/ProfileGameButtons";
import { useLobbyGameRatings } from "../lobby/useLobbyGameRatings";
import { AppTabs } from "../../shared/ui/AppTabs";
import { appThemeClasses, gameThemes } from "../../shared/ui/appTheme";
import { useAccountSelection } from "./useAccountSelection";
import { appPageWidthClasses } from "../../shared/ui/pageLayout";
import { AccountMenu } from "./AccountMenu";
import { useAccount } from "./useAccount";
import { ProfileForm } from "./ProfileForm";
import { ProfileDetails } from "../players/ProfileDetails";
import { TournamentChampionTitle } from "../players/TournamentChampionTitle";
import { readGuestRegistration } from "./guestRegistration";
import { GuestRegistrationCompletion } from "./GuestRegistrationCompletion";
import { useSocialSignIn } from "./useSocialSignIn";
import {
  clearRegistrationReturn,
  readRegistrationReturn,
  saveRegistrationReturn,
} from "./registrationReturn";
import { useNavigate } from "react-router";
export function AccountPageShell({
  children,
  layout = "form",
  game = defaultGameId,
  lobbyPath = gameCatalog[defaultGameId].lobbyPath,
  profile,
  navigation,
}: {
  children: ReactNode;
  layout?: "form" | "profile" | "login";
  game?: GameId;
  lobbyPath?: string;
  profile?: ReactNode;
  navigation?: ReactNode;
}) {
  const profileLayout = layout === "profile";
  const loginLayout = layout === "login";
  return (
    <div
      className={cn(
        "app-theme min-h-dvh text-ink",
        !profileLayout && "lobby-background",
        loginLayout && "flex flex-col",
      )}
    >
      <AppHeader homeTo="/" homeLabel="TetraBoard ロビー" theme={gameThemes[game]}>
        <AccountMenu />
      </AppHeader>
      <div
        className={
          profileLayout
            ? cn(
                "lobby-background text-ink min-h-[calc(100dvh-69px)] [@media(max-width:650px)]:min-h-[calc(100dvh-61px)]",
                appThemeClasses[gameThemes[game]],
              )
            : "contents"
        }
      >
        <main
          className={cn(
            "flex flex-col gap-5 py-8",
            profileLayout
              ? appPageWidthClasses
              : loginLayout
                ? "mx-auto w-full max-w-[600px] flex-1 justify-center px-5"
                : "mx-auto max-w-[600px] px-5",
          )}
        >
          {profileLayout && (
            <>
              {profile}
              {navigation}
            </>
          )}
          {children}
          <PrivacyLinks includeCommerce />
          {!profileLayout && (
            <div className={loginLayout ? "text-center" : undefined}>
              <AppButtonLink to={lobbyPath} appearance="quiet">
                ロビーへ
              </AppButtonLink>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
export function AccountStatus() {
  const { error, loading, pendingSource, refresh } = useAccount();
  return error ? (
    <AppCard>
      <p role="alert">{error}</p>
      <AppButton
        isDisabled={loading}
        isPending={pendingSource === "page-retry"}
        onPress={() => void refresh("page-retry")}
      >
        再試行
      </AppButton>
    </AppCard>
  ) : (
    <p role="status">ログイン状態を確認しています…</p>
  );
}
export function LoginPage() {
  const { user, loading, error } = useAccount();
  const location = useLocation();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [destination] = useState(readRegistrationReturn);
  const [handoff] = useState(readGuestRegistration);
  const adminDestination = params.get("destination") === "admin";
  const needsGoogle = adminDestination && params.get("reauth") === "google";
  const signIn = useSocialSignIn(
    "login-page",
    null,
    !loading && !error && !adminDestination && !handoff && (!user || Boolean(user.isGuest)),
  );
  useEffect(() => {
    if (params.has("error") && destination && !adminDestination)
      saveRegistrationReturn(destination, false);
  }, [params, destination, adminDestination]);
  useEffect(() => {
    if (
      !loading &&
      !error &&
      user &&
      !user.isGuest &&
      adminDestination &&
      !needsGoogle &&
      !params.has("error")
    )
      window.location.replace("/admin");
  }, [loading, error, user, adminDestination, needsGoogle, params]);
  if (handoff && !adminDestination && (!user || params.has("error") || handoff.linkGuest))
    return <GuestRegistrationCompletion flow={handoff} />;
  if (!loading && !error && user && !user.isGuest && !needsGoogle && !params.has("error")) {
    if (adminDestination) return <p role="status">管理画面へ移動しています…</p>;
    return <Navigate to={user.profileCompleted ? "/account" : "/account/setup"} replace />;
  }
  return (
    <AccountPageShell layout="login">
      {loading || error ? (
        <AccountStatus />
      ) : (
        <AppCard className="gap-6 p-6">
          <AppCard.Header className="items-center text-center">
            <h1 className="text-2xl font-bold">
              {adminDestination ? "管理画面へログイン" : "登録・ログイン"}
            </h1>
            {adminDestination && (
              <p className="text-sm text-muted">Googleアカウントでログインしてください。</p>
            )}
          </AppCard.Header>
          <AppCard.Content className="flex flex-col gap-5">
            {!adminDestination && <RegistrationBenefits />}
            {(location.state as { sessionLost?: boolean } | null)?.sessionLost && (
              <p role="alert" className="text-sm text-danger">
                ログイン状態が失われました。もう一度ログインしてください。
              </p>
            )}
            {(signIn.message || params.has("error")) && (
              <p role="alert" className="text-sm text-danger">
                {signIn.message ??
                  (params.get("error") === "email_not_found"
                    ? "Discordからメールアドレスを取得できませんでした。メールを設定したDiscordアカウントか、Googleで続けてください。"
                    : params.get("error") === "account_not_linked"
                      ? "このメールアドレスは別の方法で登録されています。最初に登録した方法でログインしてください。アカウントの自動連携は行いません。"
                      : "ログインを完了できませんでした。キャンセルした場合も、もう一度お試しいただけます。")}
              </p>
            )}
            <SocialSignInButtons
              onSignIn={(provider) =>
                void signIn.start(provider, adminDestination ? "admin" : (destination ?? undefined))
              }
              adminOnly={adminDestination}
              busy={signIn.busy}
              pendingProvider={signIn.pendingProvider}
            />
            {!adminDestination && (
              <p className="m-0 text-xs leading-relaxed text-muted">
                初めて利用する場合はアカウントを作成し、名前・ID・任意のアイコンを設定します。登録せずに遊ぶこともできます。
              </p>
            )}
            {destination && !adminDestination && (
              <AppButton
                appearance="quiet"
                isDisabled={signIn.busy}
                onPress={() => {
                  clearRegistrationReturn();
                  void navigate(destination.path, {
                    state: { registrationReturn: destination },
                    replace: true,
                  });
                }}
              >
                元の画面へ戻る
              </AppButton>
            )}
          </AppCard.Content>
        </AppCard>
      )}
    </AccountPageShell>
  );
}
export function ProfilePage({ setup = false }: { setup?: boolean }) {
  const { user, loading, error, sessionLost } = useAccount();
  const selection = useAccountSelection();
  const { game, setGame } = selection;
  // ファイル選択からの復帰による再確認では、編集中のフォームを取り外しません。
  if (!user && (loading || error))
    return (
      <AccountPageShell
        layout={setup ? "form" : "profile"}
        game={game}
        navigation={!setup && <ProfileGameButtons game={game} onChange={setGame} />}
      >
        <AccountStatus />
      </AccountPageShell>
    );
  if (!user) return <Navigate to="/login" replace state={{ sessionLost: Boolean(sessionLost) }} />;
  if (setup && user.profileCompleted) {
    if (loading || error)
      return (
        <AccountPageShell>
          <AccountStatus />
        </AccountPageShell>
      );
    return <Navigate to="/account" replace />;
  }
  if (!setup && !user.profileCompleted) return <Navigate to="/account/setup" replace />;
  if (!setup)
    return (
      <AccountProfilePage
        key={user.profileId ?? user.username}
        user={user}
        selection={selection}
        error={error}
      />
    );
  return (
    <AccountPageShell>
      {error && <AccountStatus />}
      <AppCard>
        <AppCard.Header>
          <h1 className="text-2xl font-bold">プロフィールを作成</h1>
          <p className="text-sm text-muted">名前とIDを設定し、好きなアイコンを選んでください。</p>
        </AppCard.Header>
        <AppCard.Content>
          <ProfileForm user={user} setup />
        </AppCard.Content>
      </AppCard>
    </AccountPageShell>
  );
}

const accountMobileQuery = "(max-width: 650px)";
const isAccountMobile = () => window.matchMedia(accountMobileQuery).matches;

function subscribeAccountMobile(onChange: () => void) {
  const media = window.matchMedia(accountMobileQuery);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function AccountProfilePage({
  user,
  selection: { game, mode, setGame, setMode },
  error,
}: {
  user: AccountProfile;
  selection: ReturnType<typeof useAccountSelection>;
  error: string | null;
}) {
  const showGameRatings = !user.isGuest;
  const ratings = useLobbyGameRatings(showGameRatings);
  const panelId = useId();
  const mobile = useSyncExternalStore(subscribeAccountMobile, isAccountMobile, () => false);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const editButton = (
    <AppButton
      appearance="secondary"
      className={mobile ? "self-end" : "col-start-3 row-start-1 self-start"}
      onPress={() => {
        setNotice(null);
        setEditing(true);
      }}
    >
      プロフィールを編集
    </AppButton>
  );
  return (
    <>
      <AccountPageShell
        layout="profile"
        game={game}
        profile={
          <AccountProfileCard user={user} notice={notice} editButton={editButton} mobile={mobile} />
        }
        navigation={
          <>
            {!user.isGuest && (
              <AppButtonLink
                to="/account/settings"
                className="self-start [@media(min-width:768px)]:hidden"
              >
                アカウント設定
              </AppButtonLink>
            )}
            {!user.isGuest && <SupporterManagementLink />}
            <ProfileGameButtons
              game={game}
              onChange={setGame}
              ratingForGame={(id) => ratings.games?.[id].summary}
            />
          </>
        }
      >
        <AppTabs
          selectedKey={mode}
          onSelectionChange={(key) => setMode(key as RoomMode)}
          className="contents"
        >
          <AppTabs.List
            aria-label="プロフィールの対局モード"
            hidden={!gameCatalog[game].hasModes}
            aria-hidden={!gameCatalog[game].hasModes || undefined}
            className={cn(
              "w-full min-w-0 self-start [@media(min-width:651px)]:w-[240px]",
              !gameCatalog[game].hasModes && "hidden!",
            )}
          >
            {(["singles", "doubles"] as const).map((tab) => (
              <AppTabs.Tab
                key={tab}
                id={tab}
                render={(props) =>
                  "href" in props ? (
                    <a {...props} aria-controls={props["aria-selected"] ? panelId : undefined} />
                  ) : (
                    <div {...props} aria-controls={props["aria-selected"] ? panelId : undefined} />
                  )
                }
              >
                {!gameCatalog[game].hasModes ? "" : tab === "singles" ? "シングルス" : "ダブルス"}
                <AppTabs.Indicator />
              </AppTabs.Tab>
            ))}
          </AppTabs.List>
          {error && <AccountStatus />}
          {/* 選択パネルを取り外さず、タブの参照先を同じDOMにそろえます。 */}
          <AppTabs.Panel
            id={mode}
            render={(props) => (
              <div
                {...props}
                id={panelId}
                role={!gameCatalog[game].hasModes ? undefined : props.role}
                aria-labelledby={!gameCatalog[game].hasModes ? undefined : props["aria-labelledby"]}
              />
            )}
          >
            <div className="grid min-w-0 grid-cols-1 items-start gap-5 [@media(min-width:1024px)]:grid-cols-[560px_minmax(0,1fr)]">
              <AppCard>
                <AccountStats
                  game={game}
                  mode={mode}
                  onRefresh={showGameRatings ? ratings.retry : undefined}
                />
              </AppCard>
              <MatchHistory game={game} mode={mode} />
            </div>
          </AppTabs.Panel>
        </AppTabs>
      </AccountPageShell>
      {editing && (
        <AppDialog
          title="プロフィールを編集"
          theme={gameThemes[game]}
          busy={busy}
          onClose={() => setEditing(false)}
        >
          <ProfileForm
            user={user}
            setup={false}
            theme={gameThemes[game]}
            onBusyChange={setBusy}
            onSaved={() => {
              setEditing(false);
              setNotice("プロフィールを保存しました。");
            }}
          />
        </AppDialog>
      )}
    </>
  );
}

function AccountProfileCard({
  user,
  notice,
  editButton,
  mobile,
}: {
  user: AccountProfile;
  notice: string | null;
  editButton: ReactNode;
  mobile: boolean;
}) {
  const { refresh } = useAccount();
  return (
    <AppCard data-testid="account-profile-card">
      <div className="grid grid-cols-[64px_minmax(0,1fr)_auto] items-center gap-x-4 [@media(max-width:650px)]:grid-cols-[64px_minmax(0,1fr)]">
        <AppAvatar
          src={user.avatarUrl}
          label="プロフィールアイコン"
          className="col-start-1 row-start-1 size-16 [&_svg]:size-7"
        />
        <div className="col-start-2 row-start-1 min-w-0">
          <h1 className="text-xl font-bold [overflow-wrap:anywhere]">{user.name}</h1>
          <p className="mt-1 text-sm text-muted [overflow-wrap:anywhere]">
            {user.username && `@${user.username}`}
            {user.isGuest && <span className="ml-2">ゲスト</span>}
          </p>
        </div>
        {!mobile && editButton}
      </div>
      {user.profileId && (
        <TournamentChampionTitle
          key={user.profileId}
          profileId={user.profileId}
          onUnavailable={() => void refresh("privacy")}
        />
      )}
      {!user.isGuest && (
        <ProfileDetails profileMessage={user.profileMessage} favoriteGames={user.favoriteGames} />
      )}
      {mobile && editButton}
      {notice && (
        <p role="status" className="text-sm text-brand">
          {notice}
        </p>
      )}
      {user.isGuest && <GuestAccountControls />}
    </AppCard>
  );
}
