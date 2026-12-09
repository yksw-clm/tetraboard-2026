import { useEffect } from "react";
import { Navigate, useLocation, useNavigate, useNavigation } from "react-router";
import type { AccountProfile } from "@tetraboard/protocol";
import { AppButton, AppButtonLink } from "../../shared/ui/AppButton";
import { AppCard } from "../../shared/ui/AppCard";
import { AccountPageShell, AccountStatus } from "./AccountPages";
import { linkResult, linkResultMessages, type LinkResult } from "./loginProviders";
import { SocialProviderButton } from "./SocialProviderButton";
import {
  loginProviderNames,
  providersWithX,
  standardProviders,
  xLoginEnabled,
} from "./socialProviders";
import { useAccount } from "./useAccount";
import { useLoginProviders } from "./useLoginProviders";

export function AccountSettingsPage() {
  const { user, loading, error, sessionLost, identityGeneration } = useAccount();
  const location = useLocation();
  const navigation = useNavigation();
  const returning = linkResult(location.state?.loginProviderResult);
  const attemptId: unknown = location.state?.loginProviderAttemptId;
  const profileId = user?.profileId ?? null;
  const mergeRequested = new URLSearchParams(location.search).get("guestMerge") === "1";
  const leaving = Boolean(
    navigation.location &&
    (navigation.location.pathname !== location.pathname ||
      navigation.location.search !== location.search),
  );

  if (!user || user.isGuest || mergeRequested) {
    if (loading || error)
      return (
        <AccountPageShell>
          <AccountStatus />
        </AccountPageShell>
      );
    if (!user)
      return <Navigate to="/login" replace state={{ sessionLost: Boolean(sessionLost) }} />;
    if (user.isGuest) return <Navigate to="/account" replace />;
    return (
      <Navigate
        to={user.profileCompleted ? "/account?guestMerge=1" : "/account/setup?guestMerge=1"}
        replace
      />
    );
  }
  return (
    <RegisteredAccountSettings
      key={identityGeneration ?? profileId ?? user.username ?? undefined}
      user={user}
      returning={returning}
      attemptId={attemptId}
      leaving={leaving}
    />
  );
}

function RegisteredAccountSettings({
  user,
  returning,
  attemptId,
  leaving,
}: {
  user: AccountProfile;
  returning: LinkResult | null;
  attemptId: unknown;
  leaving: boolean;
}) {
  const { loading, error } = useAccount();
  const { list, notice, message, pending, start, reload } = useLoginProviders(
    user,
    returning,
    attemptId,
    leaving,
  );
  const showX = xLoginEnabled();
  const providers = showX ? providersWithX : standardProviders;
  if (!loading && !error && !leaving) {
    if (list?.status === "blocked") {
      if (list.destination === "/account/setup" && user.profileCompleted)
        return <RecheckProfileSetup />;
      return <Navigate to={list.destination} replace />;
    }
    if (list && !user.profileCompleted) return <Navigate to="/account/setup" replace />;
  }
  let result: LinkResult | null = null;
  if (notice && list?.status === "ready") {
    if (notice.result !== "linked" && notice.result !== "already_linked") result = notice.result;
    else result = list.providers.includes(notice.provider) ? notice.result : "unavailable";
  }

  return (
    <AccountPageShell>
      <h1 className="text-2xl font-bold">アカウント設定</h1>
      {loading || error ? (
        <AccountStatus />
      ) : (
        <>
          <AppCard className="@container">
            <h2 className="text-xl font-bold">ログイン方法</h2>
            {!list ? (
              <p role="status">ログイン方法を読み込んでいます…</p>
            ) : list.status === "failed" ? (
              <p role="alert">ログイン方法を確認できませんでした。</p>
            ) : list.status === "ready" ? (
              <>
                {providers.some((provider) => !list.providers.includes(provider)) && (
                  <p className="text-sm text-muted">
                    連携すると、どの方法でも同じアカウントにログインできます。
                  </p>
                )}
                {showX && list.providers.length === 1 && list.providers[0] === "twitter" && (
                  <p className="text-sm text-muted">
                    Xが使えないときに備えて、GoogleやDiscordも連携できます。
                  </p>
                )}
                <ul
                  role="list"
                  className={`m-0 grid list-none grid-cols-1 gap-2 p-0 ${showX ? "@min-[560px]:grid-cols-3" : "@min-[480px]:grid-cols-2"}`}
                >
                  {providers.map((provider) => {
                    const name = loginProviderNames[provider];
                    const linked = list.providers.includes(provider);
                    const space = provider === "twitter" ? "" : " ";
                    return (
                      <li key={provider}>
                        <SocialProviderButton
                          provider={provider}
                          isDisabled={linked || pending !== null || leaving}
                          isPending={pending === provider}
                          onPress={() => void start(provider)}
                        >
                          {`${name}${space}${linked ? "で連携済み" : "を連携する"}`}
                        </SocialProviderButton>
                      </li>
                    );
                  })}
                </ul>
              </>
            ) : null}
            {result && <p role="status">{linkResultMessages[result]}</p>}
            {message && <p role="alert">{message}</p>}
            {(list?.status === "failed" || result === "unavailable") && (
              <AppButton
                appearance="secondary"
                isDisabled={pending !== null || leaving}
                onPress={reload}
                className="self-start"
              >
                再読み込み
              </AppButton>
            )}
          </AppCard>
          {user.profileCompleted && list && list.status !== "blocked" && (
            <AppCard>
              <h2 className="text-xl font-bold">アカウントの削除</h2>
              <AppButtonLink to="/account/deletion" appearance="secondary" className="self-start">
                アカウントを削除
              </AppButtonLink>
            </AppCard>
          )}
          <AppButtonLink to="/account" appearance="quiet" className="self-start">
            マイページへ戻る
          </AppButtonLink>
        </>
      )}
    </AccountPageShell>
  );
}

function RecheckProfileSetup() {
  const { refresh } = useAccount();
  const navigate = useNavigate();
  useEffect(() => {
    void refresh("settings-profile");
    void navigate("/account/setup", { replace: true });
  }, [navigate, refresh]);
  return null;
}
