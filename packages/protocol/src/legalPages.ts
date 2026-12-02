export const legalPages = {
  terms: { kind: "terms", path: "/terms", label: "利用規約" },
  privacy: { kind: "privacy", path: "/privacy", label: "プライバシーポリシー" },
  commerce: {
    kind: "commerce",
    path: "/commerce-disclosure",
    label: "特定商取引法に基づく表記",
  },
} as const;

export type LegalDocumentKind = keyof typeof legalPages;

export const publicLegalPages = [
  legalPages.terms,
  legalPages.privacy,
  legalPages.commerce,
] as const;

export function findPublicLegalPage(path: string) {
  return publicLegalPages.find((page) => page.path === path);
}
