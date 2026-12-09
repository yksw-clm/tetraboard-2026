import { Label, RadioGroup } from "@heroui/react";
import type { ReactNode } from "react";
import { AppRadio } from "./AppRadio";
import { BoardAppearanceOption } from "./BoardAppearanceChoiceLayout";
import {
  appearanceGroupClass,
  appearanceHeadingClass,
  appearanceOptionClass,
  appearanceOptionsClass,
} from "./boardAppearanceLayout";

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
      className={appearanceGroupClass}
      value={selected}
      onChange={onSelect}
    >
      <Label className={appearanceHeadingClass}>{heading}</Label>
      <div className={appearanceOptionsClass}>
        {ids.map((id) => {
          const name = label(id);
          return (
            <AppRadio
              key={id}
              value={id}
              aria-label={name}
              className="min-w-0 rounded-control has-checked:bg-accent/8"
            >
              <AppRadio.Content className={appearanceOptionClass}>
                <BoardAppearanceOption
                  preview={preview(id)}
                  control={
                    <AppRadio.Control>
                      <AppRadio.Indicator />
                    </AppRadio.Control>
                  }
                  label={name}
                />
              </AppRadio.Content>
            </AppRadio>
          );
        })}
      </div>
    </RadioGroup>
  );
}
