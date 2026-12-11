const mutatingMethods = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const simpleContentTypes = [
  "application/x-www-form-urlencoded",
  "multipart/form-data",
  "text/plain",
  "text/ping",
];

/**
 * 画面の Worker のルートにないリクエストかを返します。
 * ルートにないものは、URL もヘッダーも本文も変えずにサーバーの Worker へ渡します（ADR 0026）。
 */
export function isPassThrough(routeId: string | null): boolean {
  return routeId === null;
}

/**
 * SvelteKit の既定の Origin の検査と同じ条件で、自分のルートへの他サイトからの送信を拒否するかを返します。
 * 既定の検査は handle より前に動いて API へ渡すリクエストまで拒否するので、設定で外してここで行います。
 */
export function isCrossSiteSubmission(request: Request, selfOrigin: string): boolean {
  if (!mutatingMethods.has(request.method)) return false;
  if (request.headers.get("origin") === selfOrigin) return false;
  const contentType = request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
  return !contentType || simpleContentTypes.includes(contentType);
}
