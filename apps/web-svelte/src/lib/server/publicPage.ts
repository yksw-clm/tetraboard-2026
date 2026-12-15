export type PublicEnvironment = {
  APP_ORIGIN: string;
  API: { fetch(request: Request): Promise<Response> };
};
export type SetHeaders = (headers: Record<string, string>) => void;

export function publicHeaders(set: SetHeaders) {
  set({ "Cache-Control": "public, max-age=0, must-revalidate", "X-Robots-Tag": "noindex, follow" });
}

export async function readPublic<T>(
  env: PublicEnvironment,
  path: string,
  schema: { parse(value: unknown): T },
  headers?: HeadersInit,
) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  async function read() {
    const response = await env.API.fetch(
      new Request(new URL(path, env.APP_ORIGIN), {
        credentials: "omit",
        headers,
        signal: controller.signal,
      }),
    );
    if (!response.ok) return { status: response.status === 404 ? 404 : 503, data: null } as const;
    return { status: 200, data: schema.parse(await response.json()) } as const;
  }
  try {
    return await Promise.race([
      read(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error("Public API timeout"));
        }, 1500);
      }),
    ]);
  } catch {
    return { status: 503, data: null } as const;
  } finally {
    clearTimeout(timer);
  }
}
