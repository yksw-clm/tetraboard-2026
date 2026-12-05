export function BoardAppearancePlaceholder({
  className = "absolute inset-0",
}: {
  className?: string;
}) {
  return (
    <div
      role="status"
      className={`${className} grid content-start justify-items-center rounded-md bg-default/30 px-2 pt-[12%] text-center text-sm text-default-600`}
    >
      盤面を読み込んでいます…
    </div>
  );
}
