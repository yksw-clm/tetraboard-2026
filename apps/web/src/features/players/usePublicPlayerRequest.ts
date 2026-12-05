import { useEffect, useEffectEvent, useState } from "react";

export type PublicPlayerRequest<T> = { status: "loading" | "error" } | { status: "ready"; data: T };

export function usePublicPlayerRequest<T>(
  url: string | null,
  schema: { parse(value: unknown): T },
  onUnavailable?: () => void,
  headers?: HeadersInit,
) {
  const [request, setRequest] = useState<{ url: string | null; background?: boolean }>({ url });
  if (request.url !== url) setRequest({ url });
  const [response, setResponse] = useState<{
    request: typeof request;
    result: PublicPlayerRequest<T>;
  }>();
  const notifyUnavailable = useEffectEvent(() => onUnavailable?.());
  useEffect(() => {
    const url = request.url;
    if (url === null) return;
    const controller = new AbortController();
    const complete = (result: PublicPlayerRequest<T>) => {
      if (!controller.signal.aborted && (!request.background || result.status === "ready"))
        setResponse({ request, result });
    };
    void (async () => {
      try {
        const reply = await fetch(url, { cache: "no-store", signal: controller.signal, headers });
        if (controller.signal.aborted) return;
        if (!reply.ok) {
          complete({ status: "error" });
          if (reply.status === 404) notifyUnavailable();
        } else complete({ status: "ready", data: schema.parse(await reply.json()) });
      } catch {
        complete({ status: "error" });
      }
    })();
    return () => controller.abort();
  }, [request, schema, headers]);
  const result: PublicPlayerRequest<T> =
    request.url === url &&
    response &&
    (response.request === request || (request.background && response.request.url === url))
      ? response.result
      : { status: "loading" };
  return {
    result,
    retry: () => setRequest({ url }),
    recheck: () => setRequest({ url, background: result.status === "ready" }),
  };
}
