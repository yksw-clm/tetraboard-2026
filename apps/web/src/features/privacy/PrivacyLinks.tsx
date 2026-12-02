import { publicLegalPages } from "@tetraboard/protocol/legal-pages";

export function PrivacyLinks({
  newTab = false,
  includeCommerce = false,
}: {
  newTab?: boolean;
  includeCommerce?: boolean;
}) {
  const target = newTab ? "_blank" : undefined;
  const rel = newTab ? "noopener noreferrer" : undefined;
  const pages = includeCommerce
    ? publicLegalPages
    : publicLegalPages.filter(({ kind }) => kind !== "commerce");
  return (
    <nav aria-label="規約とプライバシー" className="flex flex-wrap justify-center gap-4 text-sm">
      {pages.map(({ path, label }) => (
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
