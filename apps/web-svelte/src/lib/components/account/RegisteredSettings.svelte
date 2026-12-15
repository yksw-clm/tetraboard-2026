<script lang="ts">
  import { onMount, type Snippet } from "svelte";
  import { page, navigating } from "$app/state";
  import { goto } from "$app/navigation";
  import {
    latestSessionCheck,
    loadSession,
    session,
    checkingSession,
  } from "#lib/client/session.svelte.ts";
  import type { SessionUser } from "#lib/client/session.ts";
  import {
    loginProviders,
    loginProviderNames,
    type SocialProvider,
  } from "#lib/client/socialProviders.ts";
  import {
    consumeLinkAttempt,
    isLinkAttemptId,
    linkResult,
    linkResultMessages,
    loginProviderAuthorizationUrl,
    loginProviderBlocker,
    loginProviderProfileHeader,
    loginProvidersPath,
    readLoginProviders,
    rememberLinkAttempt,
    type LinkResult,
  } from "#lib/client/loginProviders.ts";
  import ProfileSetupShell from "./ProfileSetupShell.svelte";
  import Button from "../ui/Button.svelte";
  import Card from "../ui/Card.svelte";
  import SocialProviderButton from "../SocialProviderButton.svelte";

  let { user, waiting, status }: { user: SessionUser; waiting: boolean; status: Snippet } =
    $props();
  type ProviderList =
    | { status: "ready"; providers: SocialProvider[] }
    | { status: "blocked"; destination: string }
    | { status: "failed" };
  type Generation = ReturnType<typeof latestSessionCheck>;
  const startError = "連携を開始できませんでした。もう一度お試しください。";
  const profileId = $derived(user.profileId ?? null);
  const leaving = $derived(
    !!navigating.to &&
      (navigating.to.url.pathname !== page.url.pathname ||
        navigating.to.url.search !== page.url.search),
  );
  const showX = $derived($loginProviders.includes("twitter"));
  let loaded = $state.raw<{ generation: Generation; list: ProviderList }>();
  let notice = $state.raw<{ result: LinkResult; provider: SocialProvider }>();
  let pending = $state<SocialProvider | null>(null);
  let message = $state<string>();
  let read: AbortController | undefined;
  let post: AbortController | undefined;
  const generation = $derived.by(() => {
    // 同じ本人のままでも、再確認が始まったら前の一覧を無効にする。
    checkingSession();
    return latestSessionCheck();
  });
  const list = $derived(loaded?.generation === generation ? loaded?.list : undefined);
  const destination = $derived(
    waiting || leaving || !list
      ? null
      : list.status === "blocked"
        ? list.destination
        : !user.profileCompleted
          ? "/account/setup"
          : null,
  );
  const result = $derived.by(() => {
    if (!notice || list?.status !== "ready") return null;
    if (notice.result !== "linked" && notice.result !== "already_linked") return notice.result;
    return list.providers.includes(notice.provider) ? notice.result : "unavailable";
  });
  function requestSignal(controller: AbortController) {
    return AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]);
  }
  onMount(() => {
    function stop() {
      read?.abort();
      read = undefined;
      post?.abort();
      post = undefined;
    }
    function restore(event: PageTransitionEvent) {
      if (!event.persisted) return;
      pending = null;
      notice = undefined;
      message = undefined;
      // 殻の pageshow が先に再確認を開始した場合は共有する。
      if (!checkingSession()) void loadSession();
    }
    function hide() {
      if (document.visibilityState === "hidden") post?.abort();
    }
    window.addEventListener("pagehide", stop);
    window.addEventListener("pageshow", restore);
    document.addEventListener("visibilitychange", hide);
    return () => {
      stop();
      window.removeEventListener("pagehide", stop);
      window.removeEventListener("pageshow", restore);
      document.removeEventListener("visibilitychange", hide);
    };
  });
  $effect.pre(() => {
    if (leaving) post?.abort();
  });
  $effect(() => {
    const path = destination;
    if (!path) return;
    if (path === "/account/setup" && user.profileCompleted) void loadSession();
    void goto(path, { replace: true });
  });
  async function recover(started: Generation, signal: AbortSignal) {
    if (signal.aborted || started !== latestSessionCheck()) return false;
    if (!started?.pending) void loadSession(fetch, true);
    const check = latestSessionCheck();
    return (
      !!(await check?.promise) &&
      check === latestSessionCheck() &&
      !signal.aborted &&
      session.current.status === "signed-in" &&
      session.current.user === user
    );
  }
  async function load(controller: AbortController, started: Generation) {
    let current = started;
    let next: ProviderList = { status: "failed" };
    const signal = requestSignal(controller);
    const headers = { [loginProviderProfileHeader]: profileId ?? "none" };
    const request = () =>
      fetch(loginProvidersPath, { credentials: "same-origin", cache: "no-store", signal, headers });
    try {
      let response = await request();
      if (response.status === 401 && (await recover(started, signal))) {
        current = latestSessionCheck();
        response = await request();
      }
      if (response.ok) {
        const providers = readLoginProviders(await response.json(), profileId);
        if (providers) next = { status: "ready", providers };
      } else if (response.status === 409) {
        const path = loginProviderBlocker(await response.json(), user.profileCompleted, profileId);
        if (path) next = { status: "blocked", destination: path };
      }
    } catch {
      // 古い世代の応答は表示せず、現行の世代で取り直す。
    } finally {
      if (read === controller) {
        read = undefined;
        loaded = { generation: current, list: next };
      }
    }
  }
  $effect(() => {
    // 古い応答で list が未取得のままでも、loaded の変更で取得を再開する。
    if (waiting || leaving || (loaded && loaded.generation === generation) || read) return;
    read = new AbortController();
    void load(read, generation);
  });
  $effect(() => {
    if (waiting || leaving || !profileId || list?.status !== "ready") return;
    const state = { ...window.history.state?.usr, ...page.state };
    const returning = linkResult(state.loginProviderResult);
    const attempt: unknown = state.loginProviderAttemptId;
    if (!returning || !isLinkAttemptId(attempt)) return;
    const provider = consumeLinkAttempt(attempt, profileId);
    if (provider) notice = { provider, result: returning };
  });
  async function start(provider: SocialProvider) {
    if (
      post ||
      waiting ||
      leaving ||
      !profileId ||
      list?.status !== "ready" ||
      list.providers.includes(provider)
    )
      return;
    const started = generation;
    const owner = user;
    const controller = new AbortController();
    post = controller;
    pending = provider;
    notice = undefined;
    message = undefined;
    const current = () =>
      !controller.signal.aborted &&
      started === latestSessionCheck() &&
      session.current.status === "signed-in" &&
      session.current.user === owner &&
      document.visibilityState !== "hidden";
    let redirecting = false;
    try {
      if (!current() || started?.pending) return;
      const response = await fetch(loginProvidersPath + "/link", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, profileId }),
        signal: requestSignal(controller),
      });
      if (!current()) return;
      if (response.status === 401) {
        if (await recover(started, controller.signal)) message = startError;
        return;
      }
      if (response.status === 409) {
        const path = loginProviderBlocker(await response.json(), user.profileCompleted, profileId);
        if (!current()) return;
        if (!path) throw new Error();
        loaded = { generation: started, list: { status: "blocked", destination: path } };
        return;
      }
      if (!response.ok) throw new Error();
      const body: unknown = await response.json();
      if (!current()) return;
      if (!body || typeof body !== "object" || !("status" in body)) throw new Error();
      if (body.status === "already_linked") {
        notice = { result: "already_linked", provider };
        loaded = undefined;
        return;
      }
      const url =
        body.status === "redirect" && "url" in body && loginProviderAuthorizationUrl(body.url);
      if (!url || !("attemptId" in body) || !isLinkAttemptId(body.attemptId)) throw new Error();
      rememberLinkAttempt(body.attemptId, profileId, provider);
      try {
        window.location.assign(url);
        redirecting = true;
      } catch {
        consumeLinkAttempt(body.attemptId, profileId);
        throw new Error();
      }
    } catch {
      if (current()) message = startError;
    } finally {
      if (!redirecting && post === controller) {
        post = undefined;
        pending = null;
      }
    }
  }
</script>

{#if !destination}
  <ProfileSetupShell>
    <h1 class="text-2xl font-bold">アカウント設定</h1>
    {#if waiting}
      {@render status()}
    {:else}
      <Card wrapContent={false} class="@container">
        <h2 class="text-xl font-bold">ログイン方法</h2>
        {#if !list}
          <p role="status">ログイン方法を読み込んでいます…</p>
        {:else if list.status === "failed"}
          <p role="alert">ログイン方法を確認できませんでした。</p>
        {:else if list.status === "ready"}
          {@const linkedProviders = list.providers}
          {#if $loginProviders.some((provider) => !linkedProviders.includes(provider))}
            <p class="text-sm text-muted">
              連携すると、どの方法でも同じアカウントにログインできます。
            </p>
          {/if}
          {#if showX && linkedProviders.length === 1 && linkedProviders[0] === "twitter"}
            <p class="text-sm text-muted">
              Xが使えないときに備えて、GoogleやDiscordも連携できます。
            </p>
          {/if}
          <ul
            role="list"
            class={[
              "m-0 grid list-none grid-cols-1 gap-2 p-0",
              showX ? "@min-[560px]:grid-cols-3" : "@min-[480px]:grid-cols-2",
            ]}
          >
            {#each $loginProviders as provider (provider)}
              {@const linked = linkedProviders.includes(provider)}
              <li>
                <SocialProviderButton
                  {provider}
                  disabled={linked || pending !== null || leaving}
                  pending={pending === provider}
                  onclick={() => start(provider)}
                >
                  {loginProviderNames[provider]}{linked ? "で連携済み" : "を連携する"}
                </SocialProviderButton>
              </li>
            {/each}
          </ul>
        {/if}
        {#if result}<p role="status">{linkResultMessages[result]}</p>{/if}
        {#if message}<p role="alert">{message}</p>{/if}
        {#if list?.status === "failed" || result === "unavailable"}
          <Button
            appearance="secondary"
            disabled={pending !== null || leaving}
            onclick={() => (loaded = undefined)}
            class="self-start"
          >
            再読み込み
          </Button>
        {/if}
      </Card>
      {#if user.profileCompleted && list && list.status !== "blocked"}
        <Card wrapContent={false}>
          <h2 class="text-xl font-bold">アカウントの削除</h2>
          <Button href="/account/deletion" reload={false} appearance="secondary" class="self-start">
            アカウントを削除
          </Button>
        </Card>
      {/if}
      <Button href="/account" reload={false} appearance="quiet" class="self-start">
        マイページへ戻る
      </Button>
    {/if}
  </ProfileSetupShell>
{/if}
