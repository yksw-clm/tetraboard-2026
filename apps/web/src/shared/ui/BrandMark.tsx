export function BrandMark({ size, className }: { size: number; className?: string }) {
  return (
    <img
      src="/assets/brand/tetraboard-mark.svg"
      alt=""
      width={size}
      height={size}
      className={className}
    />
  );
}
