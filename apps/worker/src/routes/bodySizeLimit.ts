import { readLimitedBody } from "./readLimitedBody";

const limit = 64 * 1024;
const exceptions = new Set([
  "POST /account/setup",
  "PATCH /account/profile",
  "POST /feedback",
  "POST /account/supporter/profile-header",
  "POST /payments/stripe/webhook",
]);

export async function bodySizeLimit(request: Request): Promise<Request | Response> {
  const pathname = new URL(request.url).pathname;
  const path = pathname === "/api" || pathname.startsWith("/api/") ? pathname.slice(4) : pathname;
  if (!request.body || exceptions.has(`${request.method} ${path}`)) return request;
  if (Number(request.headers.get("Content-Length")) > limit)
    return new Response(null, { status: 413 });
  const bytes = await readLimitedBody(request, limit);
  if (!bytes) return new Response(null, { status: 413 });
  return new Request(request.url, {
    method: request.method,
    headers: request.headers,
    body: bytes,
  });
}
