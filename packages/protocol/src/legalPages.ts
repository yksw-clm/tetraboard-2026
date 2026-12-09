// Premium の凍結中（ADR 0025）は特定商取引法に基づく表記（/commerce-disclosure）を公開しない。
export const legalPages = {
  terms: { kind: "terms", path: "/terms", label: "利用規約" },
  privacy: { kind: "privacy", path: "/privacy", label: "プライバシーポリシー" },
} as const;

export type LegalDocumentKind = keyof typeof legalPages;

export const publicLegalPages = [legalPages.terms, legalPages.privacy] as const;

export function findPublicLegalPage(path: string) {
  return publicLegalPages.find((page) => page.path === path);
}
