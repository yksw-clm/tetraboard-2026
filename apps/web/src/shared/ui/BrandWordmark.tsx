export function BrandWordmark({
  className,
  decorative,
}: {
  className: string;
  decorative?: boolean;
}) {
  return (
    <span
      className={`brand-wordmark relative inline-block aspect-[485/80] shrink-0 ${className}`}
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : "TetraBoard"}
      aria-hidden={decorative || undefined}
    >
      <span aria-hidden="true" className="brand-wordmark-tetra absolute inset-0 bg-ink" />
      <span aria-hidden="true" className="brand-wordmark-board absolute inset-0 bg-brand" />
    </span>
  );
}
