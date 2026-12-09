import { useCallback, useEffect, useRef, useState } from "react";
import { AdminApiError, adminAccessDeniedEvent } from "./api";
import { readAdminPage } from "./adminAvatarFramePage";
export function useAdminData<T>(
  url: string | null,
  parse: (body: unknown) => T,
  avatarFrames = false,
) {
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<{
    url: string | null;
    data: T | null;
    loading: boolean;
    error: string | null;
    status?: number;
    googleReauthRequired?: boolean;
  }>({ url, data: null, loading: url !== null, error: null });
  const activeRequest = useRef<AbortController | null>(null);
  const discard = useCallback(() => {
    activeRequest.current?.abort();
    setState((old) => ({ ...old, data: null, loading: false }));
  }, []);
  useEffect(() => {
    const denied = (event: Event) => {
      const { status, message, googleReauthRequired } = (event as CustomEvent<AdminApiError>)
        .detail;
      activeRequest.current?.abort();
      setState((old) => ({
        ...old,
        data: null,
        loading: false,
        status,
        error: message,
        googleReauthRequired,
      }));
    };
    window.addEventListener(adminAccessDeniedEvent, denied);
    return () => window.removeEventListener(adminAccessDeniedEvent, denied);
  }, []);
  useEffect(() => {
    if (url === null) return;
    const controller = new AbortController();
    activeRequest.current = controller;
    // リクエスト先が変わった際は、以前の条件のデータを表示しません。
    // eslint-disable-next-line react/set-state-in-effect
    setState((old) => ({
      url,
      data: old.url === url ? old.data : null,
      loading: true,
      error: null,
    }));
    void readAdminPage(url, parse, controller.signal, avatarFrames)
      .then((data) => {
        if (!controller.signal.aborted) setState({ url, data, loading: false, error: null });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted)
          setState((old) => ({
            url,
            data:
              error instanceof AdminApiError && [401, 403].includes(error.status) ? null : old.data,
            loading: false,
            error: error instanceof Error ? error.message : "取得できません。",
            status: error instanceof AdminApiError ? error.status : undefined,
            googleReauthRequired: error instanceof AdminApiError && error.googleReauthRequired,
          }));
      });
    return () => controller.abort();
  }, [url, parse, revision, avatarFrames]);
  return {
    ...(url !== null && state.url === url
      ? state
      : {
          url,
          data: null,
          loading: url !== null,
          error: null,
          status: undefined,
          googleReauthRequired: false,
        }),
    refresh: () => setRevision((old) => old + 1),
    discard,
  };
}
