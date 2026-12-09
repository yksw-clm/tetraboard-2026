import { publicLegalPages } from "@tetraboard/protocol/legal-pages";

export function PrivacyLinks({ newTab = false }: { newTab?: boolean }) {
  const target = newTab ? "_blank" : undefined;
  const rel = newTab ? "noopener noreferrer" : undefined;
  return (
    <nav aria-label="規約とプライバシー" className="flex flex-wrap justify-center gap-4 text-sm">
      {publicLegalPages.map(({ path, label }) => (
        <a
          key={path}
          aria-label={newTab ? `${label}（別タブで開きます）` : undefined}
          target={target}
          rel={rel}
          href={path}
          className="text-brand underline"
        >
          {label}
        </a>
      ))}
    </nav>
  );
}
