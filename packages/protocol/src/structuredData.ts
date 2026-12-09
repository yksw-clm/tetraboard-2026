export function renderJsonLd(data: object): string {
  const json = JSON.stringify(data).replaceAll("<", "\\u003c");
  return `<script type="application/ld+json">${json}</script>`;
}

export function renderWebSiteJsonLd(url: string): string {
  return renderJsonLd({
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "TetraBoard",
    url,
  });
}

type Breadcrumb = { name: string; url: string };

function breadcrumbList(homeUrl: string, pages: readonly Breadcrumb[]) {
  return {
    "@type": "BreadcrumbList",
    itemListElement: [{ name: "ホーム", url: homeUrl }, ...pages].map(({ name, url }, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name,
      item: url,
    })),
  };
}

export function renderBreadcrumbJsonLd(
  homeUrl: string,
  ...pages: [Breadcrumb, ...Breadcrumb[]]
): string {
  return renderJsonLd({ "@context": "https://schema.org", ...breadcrumbList(homeUrl, pages) });
}

export function renderBreadcrumbWithFaqJsonLd(
  homeUrl: string,
  page: Breadcrumb,
  questions: readonly { question: string; answer: string }[],
): string {
  return renderJsonLd({
    "@context": "https://schema.org",
    "@graph": [
      breadcrumbList(homeUrl, [page]),
      {
        "@type": "FAQPage",
        mainEntity: questions.map(({ question, answer }) => ({
          "@type": "Question",
          name: question,
          acceptedAnswer: { "@type": "Answer", text: answer },
        })),
      },
    ],
  });
}
