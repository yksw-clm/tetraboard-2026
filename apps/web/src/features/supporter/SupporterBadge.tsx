export function SupporterBadge({ months }: { months: number }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <img
        src="/assets/badges/supporter-heart.webp"
        alt=""
        width={56}
        height={56}
        className="size-14 shrink-0 object-contain [@media(max-width:650px)]:size-12"
        onError={(event) => {
          event.currentTarget.style.visibility = "hidden";
        }}
      />
      <div className="min-w-0 wrap-anywhere">
        <p className="m-0 text-sm font-semibold">サポーター</p>
        <p className="m-0 text-sm">連続{months}ヶ月</p>
      </div>
    </div>
  );
}
