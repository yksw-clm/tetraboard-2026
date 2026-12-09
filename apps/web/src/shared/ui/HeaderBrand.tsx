import type { ReactNode } from "react";
import { BrandMark } from "./BrandMark";
import { BrandWordmark } from "./BrandWordmark";

export const headerBrandLinkClasses =
  "inline-flex shrink-0 items-center gap-3 no-underline [@media(max-width:1023px)]:gap-2";

export function HeaderBrand({ children }: { children?: ReactNode }) {
  return (
    <>
      <span className="grid size-8 place-items-center">
        <BrandMark size={28} className="block [@media(max-width:1023px)]:size-[26px]" />
      </span>
      <span className="relative flex h-10 items-center [@media(max-width:1023px)]:h-[30.4px]">
        <BrandWordmark className="h-5 [@media(max-width:1023px)]:h-[15.2px]" />
        {children}
      </span>
    </>
  );
}
