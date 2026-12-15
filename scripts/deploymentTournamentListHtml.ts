export function validateDeploymentTournamentListHtml(
  html: string,
  { indexable }: { indexable: boolean },
): void {
  const robots = indexable ? "index,follow" : "noindex,follow";
  let hasRobots = false;
  const headings: string[] = [];
  new HTMLRewriter()
    .on('meta[name="robots"]', {
      element(meta) {
        if (meta.getAttribute("content") === robots) hasRobots = true;
      },
    })
    .on("h1", {
      element() {
        headings.push("");
      },
      text(chunk) {
        headings[headings.length - 1] += chunk.text;
      },
    })
    .transform(html);

  if (!hasRobots) throw new Error(`Missing tournament list robots metadata: ${robots}`);
  if (!headings.some((heading) => heading.trim() === "大会一覧"))
    throw new Error("Missing tournament list heading");
}
