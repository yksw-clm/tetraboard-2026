import type { ReactNode } from "react";
import {
  appearanceGroupClass,
  appearanceHeadingClass,
  appearanceOptionsClass,
  appearanceOptionClass,
  boardAppearanceHeadings,
} from "./boardAppearanceLayout";

export function BoardAppearanceOption({
  preview,
  control,
  label,
}: {
  preview: ReactNode;
  control: ReactNode;
  label: ReactNode;
}) {
  return (
    <>
      <span aria-hidden="true" className="size-12 overflow-hidden rounded-md">
        {preview}
      </span>
      {/* スクロールバーの幅を引いたあとも、最長の「ウォールナット」を 1 行に収めます。 */}
      <span className="flex flex-col items-center gap-0.5 whitespace-nowrap text-[0.65625rem] @min-[16rem]:text-[0.71875rem] @min-[18.75rem]:flex-row @min-[19.5rem]:text-xs">
        {control}
        <span>{label}</span>
      </span>
    </>
  );
}

export function BoardAppearanceLoadingGroup({
  family,
}: {
  family: keyof typeof boardAppearanceHeadings;
}) {
  return (
    <div className={appearanceGroupClass} aria-hidden="true">
      <span className={appearanceHeadingClass}>{boardAppearanceHeadings[family]}</span>
      <div className={appearanceOptionsClass}>
        {[0, 1, 2].map((option) => (
          <div key={option} className={appearanceOptionClass}>
            <BoardAppearanceOption
              preview={<span className="block size-full bg-surface-muted" />}
              control={<span className="size-4 shrink-0 rounded-full bg-surface-muted" />}
              label={<span className="rounded-sm bg-surface-muted text-transparent">標準</span>}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
