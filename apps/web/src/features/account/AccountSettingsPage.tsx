import { useEffect } from "react";
import { Navigate, useLocation, useNavigate, useNavigation } from "react-router";
import type { AccountProfile } from "@tetraboard/protocol";
import { AppButton, AppButtonLink } from "../../shared/ui/AppButton";
import { AppCard } from "../../shared/ui/AppCard";
import { AccountPageShell, AccountStatus } from "./AccountPages";
import {
  linkResult,
  linkResultMessages,
  loginProviderNames,
  loginProviders,
  type LinkResult,
} from "./loginProviders";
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
          <AppCard>
            <h2 className="text-xl font-bold">ログイン方法</h2>
            {!list ? (
              <p role="status">ログイン方法を読み込んでいます…</p>
            ) : list.status === "failed" ? (
              <p role="alert">ログイン方法を確認できませんでした。</p>
            ) : list.status === "ready" ? (
              <>
                {list.providers.length === 1 && (
                  <p className="text-sm text-muted">
                    今のログイン方法で本人確認した後、追加するサービスで認証します。連携すると、どちらの方法でも同じアカウントにログインできます。
                  </p>
                )}
                <ul role="list" className="m-0 list-none divide-y divide-line p-0">
                  {loginProviders.map((provider) => {
                    const name = loginProviderNames[provider];
                    const linked = list.providers.includes(provider);
                    return (
                      <li key={provider} className="flex flex-wrap items-center gap-3 py-3">
                        <div className="flex-1">
                          <p className="font-bold">{name}</p>
                          <p className="text-sm text-muted">{linked ? "連携済み" : "未連携"}</p>
                        </div>
                        {!linked && (
                          <AppButton
                            isDisabled={pending !== null || leaving}
                            isPending={pending === provider}
                            onPress={() => void start(provider)}
                          >
                            {name} を連携する
                          </AppButton>
                        )}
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
