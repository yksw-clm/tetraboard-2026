const brand = (
  <div className="flex items-center gap-2">
    <img src="/favicon.ico" width="24" height="24" alt="" className="shrink-0" />
    <span aria-hidden="true" className="text-xl leading-none font-[750] tracking-tight text-ink">
      Tetra<span className="text-brand">Board</span>
    </span>
    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
      Premium
    </span>
  </div>
);

export function SupporterBrand() {
  return brand;
}
