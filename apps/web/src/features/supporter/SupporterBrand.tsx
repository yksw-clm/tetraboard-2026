import { BrandMark } from "../../shared/ui/BrandMark";
import { BrandWordmark } from "../../shared/ui/BrandWordmark";

const brand = (
  <div className="flex items-center gap-2">
    <BrandMark size={24} className="shrink-0" />
    <BrandWordmark className="h-[16.6px]" decorative />
    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
      Premium
    </span>
  </div>
);

export function SupporterBrand() {
  return brand;
}
