import { Label, RadioGroup } from "@heroui/react";
import type { ReactNode } from "react";
import { AppRadio } from "./AppRadio";

export type BoardAppearanceSelectionProps = {
  selected: string;
  onSelect: (value: string) => void;
};

export function BoardAppearanceRadioGroup<Id extends string>({
  heading,
  ids,
  label,
  preview,
  selected,
  onSelect,
}: BoardAppearanceSelectionProps & {
  heading: string;
  ids: readonly Id[];
  label: (id: Id) => string;
  preview: (id: Id) => ReactNode;
}) {
  return (
    <RadioGroup
      orientation="horizontal"
      className="@container flex-col flex-nowrap gap-2 border-t border-line pt-3"
      value={selected}
      onChange={onSelect}
    >
      <Label className="text-sm font-[650] text-ink">{heading}</Label>
      <div className="grid grid-cols-3 gap-0.5">
        {ids.map((id) => {
          const name = label(id);
          return (
            <AppRadio
              key={id}
              value={id}
              aria-label={name}
              className="min-w-0 rounded-control has-checked:bg-accent/8"
            >
              <AppRadio.Content className="w-full flex-col gap-1 rounded-control py-1">
                <span aria-hidden="true" className="size-12 overflow-hidden rounded-md">
                  {preview(id)}
                </span>
                {/* スクロールバーの幅を引いたあとも、最長の「ウォールナット」を 1 行に収める。 */}
                <span className="flex flex-col items-center gap-0.5 whitespace-nowrap text-[0.65625rem] @min-[16rem]:text-[0.71875rem] @min-[18.75rem]:flex-row @min-[19.5rem]:text-xs">
                  <AppRadio.Control>
                    <AppRadio.Indicator />
                  </AppRadio.Control>
                  <span>{name}</span>
                </span>
              </AppRadio.Content>
            </AppRadio>
          );
        })}
      </div>
    </RadioGroup>
  );
}
