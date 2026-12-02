import { legalDocuments, legalDocumentSignature } from "@tetraboard/protocol/privacy";
import type { LegalDocumentKind } from "@tetraboard/protocol/legal-pages";
import { AccountPageShell } from "../account/AccountPages";
import { AppCard } from "../../shared/ui/AppCard";
export function LegalPage({ kind }: { kind: LegalDocumentKind }) {
  const doc = legalDocuments[kind];
  return (
    <AccountPageShell lobbyPath="/">
      <AppCard>
        <h1 className="text-2xl font-bold">{doc.title}</h1>
        <p>{legalDocumentSignature(kind)}</p>
        {doc.sections.map(([title, body, link]) => (
          <section key={title} className="flex flex-col gap-2">
            <h2 className="text-lg font-bold">{title}</h2>
            <p className="whitespace-pre-wrap leading-relaxed">{body}</p>
            {link && (
              <p>
                <a href={link.href} className="text-brand underline">
                  {link.label}
                </a>
              </p>
            )}
          </section>
        ))}
        <a href="mailto:support@tetraboard.net" className="text-brand underline">
          support@tetraboard.net
        </a>
      </AppCard>
    </AccountPageShell>
  );
}
