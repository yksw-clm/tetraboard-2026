const xEtagPrefix = "x-login:";

export function fetchLoginHtmlAsset(request: Request, assets: Fetcher, showX: boolean) {
  if (!showX) return assets.fetch(request);
  const headers = new Headers(request.headers);
  // X の設定変更前の HTML は、同じアセットから作ったものでも再利用しません。
  const match = headers.get("If-None-Match");
  if (match && match !== "*") {
    const tags = [...match.matchAll(/"([^"]*)"/g)]
      .map((tag) => tag[1]!)
      .filter((tag) => tag.startsWith(xEtagPrefix))
      .map((tag) => `"${tag.slice(xEtagPrefix.length)}"`);
    if (tags.length) headers.set("If-None-Match", tags.join(", "));
    else headers.delete("If-None-Match");
  }
  for (const header of ["If-Modified-Since", "Range", "If-Range"]) headers.delete(header);
  return assets.fetch(new Request(request, { headers }));
}

export function withLoginProviderMeta(request: Request, response: Response, showX: boolean) {
  if (!showX) return response;
  if (
    response.status !== 304 &&
    (!response.ok || !response.headers.get("Content-Type")?.toLowerCase().startsWith("text/html"))
  )
    return response;

  const headers = new Headers(response.headers);
  const etag = headers.get("ETag")?.match(/^(?:W\/)?"([^"]*)"$/)?.[1];
  if (etag !== undefined) headers.set("ETag", `W/"${xEtagPrefix}${etag}"`);
  for (const header of ["Content-Length", "Last-Modified"]) headers.delete(header);
  const html = new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
  if (request.method !== "GET" || !html.body) return html;
  return new HTMLRewriter()
    .on("head", {
      element(element) {
        element.append(
          '<meta name="tetraboard-login-providers" content="google twitter discord">',
          {
            html: true,
          },
        );
      },
    })
    .transform(html);
}
