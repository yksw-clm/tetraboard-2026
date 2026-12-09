import {
  legalDocuments,
  legalDocumentSignature,
  type LegalDocument,
} from "@tetraboard/protocol/privacy";
import { publicLegalPages, type LegalDocumentKind } from "@tetraboard/protocol/legal-pages";

const escape = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");

function linkHtml({ href, label }: { href: string; label: string }): string {
  return `<a href="${escape(href)}">${escape(label)}</a>`;
}

export function legalPageLinksHtml(): string {
  return publicLegalPages.map(({ path, label }) => linkHtml({ href: path, label })).join(" ");
}

export function renderLegalDocumentHtml(
  template: string,
  doc: Pick<LegalDocument, "title" | "sections">,
  signature: string,
): string {
  const title = escape(doc.title);
  const sections = doc.sections
    .map(
      ([heading, text, link]) =>
        `<section><h2>${escape(heading)}</h2><p>${escape(text)}</p>${link ? `<p>${linkHtml(link)}</p>` : ""}</section>`,
    )
    .join("");
  const body =
    `<main class="app-theme mx-auto max-w-[600px] p-5 flex flex-col gap-5">` +
    `<h1>${title}</h1><p>${escape(signature)}</p>${sections}` +
    `<p>${linkHtml({ href: "mailto:support@tetraboard.net", label: "support@tetraboard.net" })}</p>` +
    `<nav>${legalPageLinksHtml()} ${linkHtml({ href: "/", label: "ロビーへ" })}</nav></main>`;
  return template
    .replace(/<title>.*?<\/title>/s, () => `<title>${title} | TetraBoard</title>`)
    .replace('<div id="root"></div>', () => `<div id="root">${body}</div>`);
}

export async function legalHtml(request: Request, assets: Fetcher, kind: LegalDocumentKind) {
  const response = await assets.fetch(
    new Request(new URL("/app.html", request.url), { method: "GET" }),
  );
  if (!response.ok) return response;
  const html = renderLegalDocumentHtml(
    await response.text(),
    legalDocuments[kind],
    legalDocumentSignature(kind),
  );
  return new Response(request.method === "HEAD" ? null : html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, follow",
    },
  });
}
