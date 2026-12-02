import { expect } from "bun:test";
import { publicLegalPages } from "@tetraboard/protocol/legal-pages";

export function expectPublicLegalLinks(html: string) {
  const nav = html.match(/<nav aria-label="規約とプライバシー">([\s\S]*?)<\/nav>/)?.[1];
  expect(nav).toBeDefined();
  const links = [...nav!.matchAll(/<a href="([^"]+)">([^<]+)<\/a>/g)].map(([, path, label]) => ({
    path,
    label,
  }));
  expect(links).toEqual(publicLegalPages.map(({ path, label }) => ({ path, label })));
}
